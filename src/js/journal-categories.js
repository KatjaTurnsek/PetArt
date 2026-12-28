/** Filter the Journal index while retaining normal, crawlable fragment links. */
(() => {
  const directory = document.querySelector(".journal-directory");
  if (!directory) return;
  const links = [...directory.querySelectorAll("[data-journal-category]")];
  const cards = [...directory.querySelectorAll("[data-category]")];
  const mobile = directory.querySelector(".journal-category-mobile");
  const selectedLabel = directory.querySelector("[data-journal-selected]");
  const defaultCategory = "all-articles";

  function updateCategory() {
    const requested = location.hash.slice(1);
    const category = links.some((link) => link.dataset.journalCategory === requested)
      ? requested : defaultCategory;
    cards.forEach((card) => {
      card.hidden = category !== defaultCategory && card.dataset.category !== category;
    });
    links.forEach((link) => {
      if (link.dataset.journalCategory === category) {
        link.setAttribute("aria-current", "true");
        if (selectedLabel) selectedLabel.textContent = link.textContent.trim();
      } else {
        link.removeAttribute("aria-current");
      }
    });
  }

  links.forEach((link) => {
    link.addEventListener("click", (event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
      event.preventDefault();
      if (location.hash !== link.hash) history.pushState(null, "", link.hash);
      updateCategory();
      if (mobile?.open && mobile.contains(link)) {
        mobile.open = false;
        mobile.querySelector("summary")?.focus({ preventScroll: true });
      }
    });
  });
  window.addEventListener("hashchange", updateCategory);
  window.addEventListener("popstate", updateCategory);
  updateCategory();
})();
