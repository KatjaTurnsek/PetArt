import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";

/**
 * Portrait Atelier — Abandoned enquiry cleanup.
 *
 * Server-only maintenance function.
 *
 * Removes expired and cancelled enquiries,
 * associated storage files and outdated rate-limit records.
 *
 * Dry-run mode is enabled by default.
 * Completed enquiries are never eligible for cleanup.
 */

const ENQUIRY_RETENTION_DAYS = 7;
const RATE_LIMIT_RETENTION_DAYS = 2;
const CANCELLATION_RETENTION_DAYS = 30;
const MAX_ENQUIRIES_PER_RUN = 20;

const REFERENCE_BUCKET = "portrait-references";
const COMPOSITION_BUCKET = "portrait-composition-previews";

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
): Response {
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
    },
  });
}

function daysAgo(days: number): string {
  return new Date(
    Date.now() - days * 24 * 60 * 60 * 1000,
  ).toISOString();
}

function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

export default {
  fetch: withSupabase(
    { auth: "secret" },
    async (request, ctx) => {
      if (request.method !== "POST") {
        return jsonResponse(
          {
            success: false,
            message: "Use POST.",
          },
          405,
        );
      }

      let input: unknown;

      try {
        input = await request.json();
      } catch {
        return jsonResponse(
          {
            success: false,
            message: "Invalid JSON.",
          },
          400,
        );
      }

      if (
        !isRecord(input) ||
        (
          input.dryRun !== undefined &&
          typeof input.dryRun !== "boolean"
        )
      ) {
        return jsonResponse(
          {
            success: false,
            message: "Invalid cleanup request.",
          },
          422,
        );
      }

      // Never delete data unless explicitly requested.
      const dryRun = input.dryRun !== false;

      const enquiryCutoff = daysAgo(
        ENQUIRY_RETENTION_DAYS,
      );

      const rateLimitCutoff = daysAgo(
        RATE_LIMIT_RETENTION_DAYS,
      );

      const cancellationCutoff = daysAgo(
        CANCELLATION_RETENTION_DAYS,
      );

      const admin = ctx.supabaseAdmin;

      /** Lists stored files, including unrecorded uploads. */
      async function listEnquiryFiles(
        bucketName: string,
        enquiryId: string,
      ): Promise<string[]> {
        const paths: string[] = [];
        const pageSize = 100;
        let offset = 0;

        while (true) {
          const { data: files, error } = await admin.storage
            .from(bucketName)
            .list(enquiryId, {
              limit: pageSize,
              offset,
              sortBy: { column: "name", order: "asc" },
            });

          if (error || !files) {
            throw new Error("Unable to retrieve stored enquiry files.");
          }

          for (const file of files) {
            if (file.id !== null) {
              paths.push(`${enquiryId}/${file.name}`);
            }
          }

          if (files.length < pageSize) break;
          offset += pageSize;
        }

        return paths;
      }

      const summary = {
        dryRun,
        eligibleEnquiries: 0,
        referenceFiles: 0,
        compositionPreviews: 0,
        deletedEnquiries: 0,
        deletedReferenceFiles: 0,
        deletedCompositionPreviews: 0,
        expiredRateLimitRecords: 0,
        expiredCancellationRecords: 0,
        deletedRateLimitRecords: 0,
        deletedCancellationRecords: 0,
        failedEnquiries: 0,
      };

      try {
        // Find abandoned enquiries only.
        const eligibilityFilter = `cancelled_at.lt.${enquiryCutoff},` +
          `and(cancelled_at.is.null,upload_expires_at.lt.${enquiryCutoff})`;

        const { data: enquiries, error: enquiryError } = await admin
          .from("portrait_enquiries")
          .select("id")
          .is("completed_at", null)
          .or(eligibilityFilter)
          .order("created_at", {
            ascending: true,
          })
          .limit(MAX_ENQUIRIES_PER_RUN);

        if (enquiryError || !enquiries) {
          throw new Error(
            "Unable to identify abandoned enquiries.",
          );
        }

        summary.eligibleEnquiries = enquiries.length;

        // Count expired maintenance records.
        const {
          count: rateLimitCount,
          error: rateLimitCountError,
        } = await admin
          .from("portrait_enquiry_rate_limits")
          .select("*", {
            count: "exact",
            head: true,
          })
          .lt("created_at", rateLimitCutoff);

        if (rateLimitCountError) {
          throw new Error(
            "Unable to count expired rate-limit records.",
          );
        }

        summary.expiredRateLimitRecords = rateLimitCount ?? 0;

        const {
          count: cancellationCount,
          error: cancellationCountError,
        } = await admin
          .from("portrait_cancelled_submissions")
          .select("*", {
            count: "exact",
            head: true,
          })
          .lt("cancelled_at", cancellationCutoff);

        if (cancellationCountError) {
          throw new Error(
            "Unable to count expired cancellation records.",
          );
        }

        summary.expiredCancellationRecords = cancellationCount ?? 0;

        // Process abandoned enquiries individually.
        for (const enquiry of enquiries) {
          try {
            const referencePaths = await listEnquiryFiles(
              REFERENCE_BUCKET,
              enquiry.id,
            );

            const previewPaths = await listEnquiryFiles(
              COMPOSITION_BUCKET,
              enquiry.id,
            );

            summary.referenceFiles += referencePaths.length;
            summary.compositionPreviews += previewPaths.length;

            // Dry-run mode must never modify data.
            if (dryRun) {
              continue;
            }

            // Recheck eligibility before removing files.
            const {
              data: eligible,
              error: eligibilityError,
            } = await admin
              .from("portrait_enquiries")
              .select("id")
              .eq("id", enquiry.id)
              .is("completed_at", null)
              .or(eligibilityFilter)
              .maybeSingle();

            if (eligibilityError || !eligible) {
              throw new Error(
                "Enquiry cleanup eligibility changed.",
              );
            }

            // Remove original reference files.
            if (referencePaths.length > 0) {
              const { error: storageError } = await admin.storage
                .from(REFERENCE_BUCKET)
                .remove(referencePaths);

              if (storageError) {
                throw new Error(
                  "Reference storage cleanup failed.",
                );
              }

              summary.deletedReferenceFiles += referencePaths.length;
            }

            // Remove the composition preview.
            if (previewPaths.length > 0) {
              const { error: storageError } = await admin.storage
                .from(COMPOSITION_BUCKET)
                .remove(previewPaths);

              if (storageError) {
                throw new Error(
                  "Composition storage cleanup failed.",
                );
              }

              summary.deletedCompositionPreviews += previewPaths.length;
            }

            // Delete the enquiry only after storage cleanup.
            // Foreign keys cascade to reference and preview records.
            const {
              data: deleted,
              error: deleteError,
            } = await admin
              .from("portrait_enquiries")
              .delete()
              .eq("id", enquiry.id)
              .is("completed_at", null)
              .or(eligibilityFilter)
              .select("id")
              .maybeSingle();

            if (deleteError || !deleted) {
              throw new Error(
                "Abandoned enquiry deletion failed.",
              );
            }

            summary.deletedEnquiries += 1;
          } catch (error: unknown) {
            summary.failedEnquiries += 1;

            console.error(
              "Enquiry cleanup failed:",
              error instanceof Error ? error.message : "Unknown error",
            );
          }
        }

        if (!dryRun) {
          // Remove outdated rate-limit records.
          const {
            count: deletedRateLimits,
            error: rateLimitDeleteError,
          } = await admin
            .from("portrait_enquiry_rate_limits")
            .delete({
              count: "exact",
            })
            .lt("created_at", rateLimitCutoff);

          if (rateLimitDeleteError) {
            throw new Error(
              "Rate-limit cleanup failed.",
            );
          }

          summary.deletedRateLimitRecords = deletedRateLimits ?? 0;

          // Remove outdated cancellation identifiers.
          const {
            count: deletedCancellations,
            error: cancellationDeleteError,
          } = await admin
            .from("portrait_cancelled_submissions")
            .delete({
              count: "exact",
            })
            .lt("cancelled_at", cancellationCutoff);

          if (cancellationDeleteError) {
            throw new Error(
              "Cancellation record cleanup failed.",
            );
          }

          summary.deletedCancellationRecords = deletedCancellations ?? 0;
        }

        const success = summary.failedEnquiries === 0;

        return jsonResponse(
          {
            success,
            ...summary,
          },
          success ? 200 : 503,
        );
      } catch (error: unknown) {
        console.error(
          "Maintenance cleanup failed:",
          error instanceof Error ? error.message : "Unknown error",
        );

        return jsonResponse(
          {
            success: false,
            message: "Maintenance cleanup could not be completed.",
            ...summary,
          },
          503,
        );
      }
    },
  ),
};
