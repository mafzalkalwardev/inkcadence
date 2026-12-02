export function homeHtml() {
  return `
  <section id="home" class="panel rise home">
    <h2>Write in handwriting</h2>
    <p class="muted">Pick a ready style and type your words — no sign-in needed. For pages in <em>your</em> own hand, sign in and upload your written pages.</p>
    <div class="home-actions">
      <button type="button" id="btnGuestWrite">Write with a ready style</button>
      <button type="button" class="ghost" id="btnOwnHand">Use my own handwriting</button>
    </div>
    <div id="homeMsg" aria-live="polite"></div>
  </section>`;
}
