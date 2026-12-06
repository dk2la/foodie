// Account deletion without the app (ADR 0069): email → code → the API deletes the account.
(() => {
  const form = document.getElementById("delete-account");
  const apiUrl = form?.dataset.apiUrl;
  if (!form || !apiUrl) return;
  form.hidden = false;

  const emailStep = document.getElementById("delete-step-email");
  const codeStep = document.getElementById("delete-step-code");
  const emailInput = document.getElementById("delete-email");
  const codeInput = document.getElementById("delete-code");
  const status = document.getElementById("delete-status");
  let busy = false;

  const say = (text) => {
    status.textContent = text;
  };

  async function post(path, body) {
    const res = await fetch(`${apiUrl}/account-deletion/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy) return;
    busy = true;
    try {
      const email = emailInput.value.trim();
      if (codeStep.hidden) {
        const res = await post("code", { email });
        if (res.status === 429) return say("Too many requests. Try again in an hour.");
        if (res.status !== 200) return say("Check the email address and try again.");
        emailStep.hidden = true;
        codeStep.hidden = false;
        codeInput.focus();
        say(
          `If ${email} is linked to an account, we sent it a code. It can take a minute; check spam too.`,
        );
        return;
      }
      if (!window.confirm("Delete the account and all its data? This can't be undone.")) return;
      const res = await post("confirm", { email, code: codeInput.value.trim() });
      if (res.status === 200) {
        form.replaceChildren(
          Object.assign(document.createElement("p"), {
            textContent: "Your account and all its data are deleted.",
          }),
        );
        return;
      }
      if (res.status === 400)
        return say("That code is wrong or has expired. Check it or start again.");
      if (res.status === 429) return say("Too many requests. Try again in an hour.");
      say("Something went wrong. Try again later, or write to us.");
    } catch {
      say("Couldn't reach the server. Check your connection and try again.");
    } finally {
      busy = false;
    }
  });
})();
