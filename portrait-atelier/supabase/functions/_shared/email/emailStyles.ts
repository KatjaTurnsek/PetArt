/**
 * Pet Art with Heart — Shared email design.
 *
 * Email-safe styles for artist notifications
 * and customer confirmation messages.
 */

export const EMAIL_BRAND = {
    name: "Pet Art with Heart",
    website: "https://pet-art.net",
    colors: {
        background: "#EDE8E0",
        paper: "#FFFCF8",
        accent: "#A75B39",
        heading: "#342D29",
        body: "#443A34",
        muted: "#77685F",
        panel: "#F6F0E9",
        border: "#E5D8CA",
    },
} as const;

/**
 * Escapes user-provided content before inserting it
 * into HTML emails.
 */
export function escapeEmailHtml(value: unknown): string {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

/**
 * Shared responsive email wrapper.
 *
 * Tables and inline styles provide compatibility
 * with common email clients.
 */
export function emailLayout(
    title: string,
    content: string,
): string {
    const { colors } = EMAIL_BRAND;

    return `<!doctype html>
  <html lang="en">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapeEmailHtml(title)}</title>
  </head>
  <body style="margin:0;padding:0;background:${colors.background};">
    <table role="presentation" cellpadding="0" cellspacing="0"
      width="100%" style="background:${colors.background};">
      <tr>
        <td align="center" style="padding:32px 16px;">
          <table role="presentation" cellpadding="0" cellspacing="0"
            width="100%" style="max-width:600px;background:${colors.paper};">
            <tr>
              <td style="padding:40px 36px 24px;text-align:center;">
                <div style="font-family:Georgia,serif;font-size:15px;
                  letter-spacing:2px;color:${colors.accent};">
                  PET ART WITH HEART
                </div>
                <div style="height:2px;width:44px;background:${colors.accent};
                  margin:20px auto 0;"></div>
              </td>
            </tr>
            <tr>
              <td style="padding:0 36px 36px;
                font-family:Arial,Helvetica,sans-serif;
                font-size:15px;line-height:1.7;color:${colors.body};">
                ${content}
              </td>
            </tr>
            <tr>
              <td style="padding:24px 20px;border-top:1px solid ${colors.border};
                text-align:center;font-family:Arial,Helvetica,sans-serif;
                font-size:12px;line-height:1.7;color:${colors.muted};">
                Fine Art Pet Portraits<br>
                <a href="${EMAIL_BRAND.website}"
                  style="color:${colors.accent};text-decoration:none;">
                  pet-art.net
                </a>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
  </html>`;
}
