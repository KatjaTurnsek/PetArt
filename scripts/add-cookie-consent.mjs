/* Integrate cookie consent into all website language versions. */

import { readFile, writeFile, readdir } from "node:fs/promises";
import path from "node:path";

const DIRECTORIES = [".", "html", "se", "si"];

const SETTINGS_LABELS = {
  en: "Cookie settings",
  sv: "Cookieinställningar",
  sl: "Nastavitve piškotkov",
};

const SCRIPT_FILES = [
  "cookie-consent.js",
  "cookie-translations.js",
  "analytics.js",
  "cookie-consent-ui.js",
];

const component = await readFile("src/components/cookie-consent.html", "utf8");

/**
 * Determine the page language from its directory.
 */
function getLanguage(directory) {
  if (directory === "se") return "sv";
  if (directory === "si") return "sl";

  return "en";
}

/**
 * Integrate cookie consent into an HTML page.
 */
async function updatePage(filePath, language) {
  const original = await readFile(filePath, "utf8");
  let html = original;

  const footerPattern = /<footer\b[^>]*>[\s\S]*?<\/footer>/i;

  if (!footerPattern.test(html)) {
    console.warn(`Skipped — no footer: ${filePath}`);
    return;
  }

  let validFooter = true;

  html = html.replace(footerPattern, (footer) => {
    // Add the permanent cookie settings button.
    if (!footer.includes("data-cookie-settings")) {
      const navPattern = /(<nav\b[^>]*class="[^"]*\bfooter-links\b[^"]*"[^>]*>[\s\S]*?)(<\/nav>)/i;

      if (!navPattern.test(footer)) {
        validFooter = false;
        return footer;
      }

      const button = `
        <button type="button" data-cookie-settings>
          ${SETTINGS_LABELS[language]}
        </button>
      `;

      footer = footer.replace(
        navPattern,
        (_, content, closingTag) => content + button + closingTag
      );
    }

    // Add the consent component before copyright.
    if (footer.includes('id="cookie-consent"')) {
      const componentPattern = /<section\b[^>]*id="cookie-consent"[^>]*>[\s\S]*?<\/section>/i;

      footer = footer.replace(componentPattern, () => component.trim());
    } else {
      const copyrightPattern = /<p\b[^>]*class="[^"]*\bcopyright\b[^"]*"[^>]*>/i;

      if (!copyrightPattern.test(footer)) {
        validFooter = false;
        return footer;
      }

      footer = footer.replace(copyrightPattern, (match) => `${component.trim()}\n${match}`);
    }

    return footer;
  });

  if (!validFooter) {
    console.warn(`Skipped — unexpected footer: ${filePath}`);
    return;
  }

  // Ensure that the consent scripts load in the correct order.
  const analyticsPattern = /<script\b[^>]*src="\/src\/js\/analytics\.js"[^>]*>\s*<\/script>/i;

  if (!analyticsPattern.test(html)) {
    console.warn(`Skipped — no analytics script: ${filePath}`);
    return;
  }

  const hasAllScripts = SCRIPT_FILES.every((file) => html.includes(`/src/js/${file}`));

  if (!hasAllScripts) {
    for (const file of SCRIPT_FILES) {
      const escapedFile = file.replace(".", "\\.");

      const pattern = new RegExp(
        `<script\\b[^>]*src="/src/js/${escapedFile}"[^>]*>\\s*</script>`,
        "gi"
      );

      html = html.replace(pattern, "");
    }

    const scripts = SCRIPT_FILES.map(
      (file) => `<script defer src="/src/js/${file}"></script>`
    ).join("\n");

    html = html.replace(/<\/body>/i, (match) => `${scripts}\n${match}`);
  }

  if (html === original) {
    console.info(`Already integrated: ${filePath}`);
    return;
  }

  await writeFile(filePath, html, "utf8");

  console.info(`Updated: ${filePath}`);
}

// Process website pages only.
for (const directory of DIRECTORIES) {
  const files = await readdir(directory, {
    withFileTypes: true,
  });

  const language = getLanguage(directory);

  for (const file of files) {
    if (!file.isFile() || !file.name.endsWith(".html")) {
      continue;
    }

    await updatePage(path.join(directory, file.name), language);
  }
}

console.info("Cookie consent integration completed.");
