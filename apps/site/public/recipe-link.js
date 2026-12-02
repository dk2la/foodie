// The Recipe Link page (`/r/<id>`, ADR 0030): shown when the app is not installed.
// Fills in the Catalog Recipe's title from the API and points "Open in the app" at it.
(() => {
  const id = /^\/r\/([0-9a-f-]{36})\/?$/i.exec(location.pathname)?.[1];
  if (!id) return;

  const open = document.getElementById("open-in-app");
  if (open) open.href = `foodie://catalog/${id}`;

  const apiUrl = document.querySelector("[data-api-url]")?.dataset.apiUrl;
  if (!apiUrl) return;
  fetch(`${apiUrl}/links/catalog/${id}`)
    .then((res) => (res.ok ? res.json() : null))
    .then((recipe) => {
      if (!recipe?.title) return;
      const title = document.getElementById("recipe-title");
      if (title) title.textContent = recipe.title;
      document.title = `${recipe.title} · ${document.title.split(" · ").pop()}`;
    })
    .catch(() => {});
})();
