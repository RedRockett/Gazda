// GAZDA's own interface icons: one hand-drawn set on a 24×24 grid, 1.8 stroke, round caps.
// Lines use the text colour; class "f" shapes get the warm gold fill, "d" shapes are solid dots.
// In HTML: <i class="ic" data-ic="menu"></i> (filled in by mountIcons). In JS: ic('menu').
const DRAW = {
  menu: '<path d="M4 6.5h16M4 12h16M4 17.5h10"/>',
  trade: '<circle class="f" cx="4.6" cy="8" r="2.1"/><path d="M9.5 8H20M16.8 4.8 20 8l-3.2 3.2"/><circle class="f" cx="19.4" cy="16.5" r="2.1"/><path d="M14.5 16.5H4M7.2 13.3 4 16.5l3.2 3.2"/>',
  scales: '<path class="f" d="M2.4 14h6.8a3.4 3.4 0 0 1-6.8 0zM14.8 14h6.8a3.4 3.4 0 0 1-6.8 0z"/><path d="M12 3.5v16.5M8 20.5h8M5.8 6.5h12.4M2.4 14 5.8 6.5 9.2 14M14.8 14l3.4-7.5 3.4 7.5"/>',
  sound: '<path class="f" d="M3.5 9.5v5H7l5 4v-13l-5 4z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18.2 6.2a8.2 8.2 0 0 1 0 11.6"/>',
  soundLow: '<path class="f" d="M5.5 9.5v5H9l5 4v-13l-5 4z"/><path d="M17.5 9.5a3.6 3.6 0 0 1 0 5"/>',
  mute: '<path class="f" d="M3.5 9.5v5H7l5 4v-13l-5 4z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>',
  music: '<path d="M9.5 17.5V6.2L19 4v11.5M9.5 9.8 19 7.6"/><circle class="f" cx="7" cy="17.5" r="2.5"/><circle class="f" cx="16.5" cy="15.5" r="2.5"/>',
  camera: '<path d="m15.5 11 5.5-3v8l-5.5-3z"/><rect class="f" x="3" y="6.5" width="12.5" height="11" rx="2.6"/><circle class="d" cx="6.8" cy="10" r="1.1"/>',
  fullscreen: '<path d="M4 9V5.2A1.2 1.2 0 0 1 5.2 4H9M15 4h3.8A1.2 1.2 0 0 1 20 5.2V9M20 15v3.8a1.2 1.2 0 0 1-1.2 1.2H15M9 20H5.2A1.2 1.2 0 0 1 4 18.8V15"/>',
  fullscreenExit: '<path d="M9 4v3.8A1.2 1.2 0 0 1 7.8 9H4M20 9h-3.8A1.2 1.2 0 0 1 15 7.8V4M15 20v-3.8a1.2 1.2 0 0 1 1.2-1.2H20M4 15h3.8A1.2 1.2 0 0 1 9 16.2V20"/>',
  deed: '<path class="f" d="M5 9V5.5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2V9z"/><rect x="5" y="3.5" width="14" height="17" rx="2"/><path d="M8.5 12.8h7M8.5 16.3h4.5"/>',
  dice: '<rect class="f" x="4" y="4" width="16" height="16" rx="4"/><circle class="d" cx="8.6" cy="8.6" r="1.4"/><circle class="d" cx="12" cy="12" r="1.4"/><circle class="d" cx="15.4" cy="15.4" r="1.4"/>',
  next: '<path d="M4 12h15M13 6l6 6-6 6"/>',
  wait: '<path class="f" d="M8 20.5v-2.7l4-3.3 4 3.3v2.7z"/><path d="M7 3.5h10M7 20.5h10M8 3.5v3.2L12 12l4-5.3V3.5M8 20.5v-3.2L12 12l4 5.3v3.2"/>',
  sliders: '<path d="M4 6.5h16M4 12h16M4 17.5h16"/><circle class="f" cx="9" cy="6.5" r="2.2"/><circle class="f" cx="15.5" cy="12" r="2.2"/><circle class="f" cx="7.5" cy="17.5" r="2.2"/>',
  book: '<path class="f" d="M12 6.7C10 5.2 7 4.7 3.8 5.1v13c3.2-.4 6.2.1 8.2 1.6 2-1.5 5-2 8.2-1.6v-13C17 4.7 14 5.2 12 6.7z"/><path d="M12 6.7v13"/>',
  restart: '<path d="M19.5 12.5a7.5 7.5 0 1 1-2.3-5.8M19.5 3.5v4.2h-4.2"/>',
  door: '<rect class="f" x="4" y="3.5" width="9.5" height="17" rx="1.8"/><circle class="d" cx="10.6" cy="12" r="1.1"/><path d="M16.5 12H21M18.4 9.2 21.2 12l-2.8 2.8"/>',
  house: '<path class="f" d="M4 11.3 12 4.5l8 6.8v8.2H4z"/><path d="m8.8 14.6 2.3 2.3 4.2-4.5"/>',
  bot: '<path d="M12 8V5.5"/><circle class="d" cx="12" cy="4" r="1.5"/><rect class="f" x="4" y="8" width="16" height="11.5" rx="3.6"/><circle class="d" cx="9" cy="12.7" r="1.25"/><circle class="d" cx="15" cy="12.7" r="1.25"/><path d="M9.8 16.2h4.4"/>',
  city: '<path d="M2.8 20.5h18.4"/><path class="f" d="M9 20.5V5.3L15 3.5v17z"/><path d="M4 20.5V11h5M15 9.5h5v11M12 8.5v.01M12 12v.01M12 15.5v.01M17.5 13v.01M17.5 16.5v.01M6.5 14.5v.01"/>',
  people: '<circle class="f" cx="9" cy="8" r="3.3"/><path class="f" d="M3 19.5c0-3.4 2.6-5.7 6-5.7s6 2.3 6 5.7z"/><path d="M15.7 5a3.2 3.2 0 0 1 0 6M17.5 14.3c2.2.7 3.5 2.7 3.5 5.2"/>',
  card: '<rect x="5.5" y="3.5" width="13" height="17" rx="2.2"/><path class="f" d="m12 8 2.9 4-2.9 4-2.9-4z"/>',
  back: '<path d="M8.5 5.5 4 10l4.5 4.5M4 10h11a4.7 4.7 0 0 1 0 9.4h-3"/>',
  play: '<path class="f" d="M7.5 5v14L19 12z"/>',
  pause: '<rect class="f" x="6" y="5" width="4.2" height="14" rx="1.3"/><rect class="f" x="13.8" y="5" width="4.2" height="14" rx="1.3"/>',
  prev: '<path class="f" d="M18 5.5v13L8.5 12z"/><path d="M5.5 5.5v13"/>',
  skip: '<path class="f" d="M6 5.5v13l9.5-6.5z"/><path d="M18.5 5.5v13"/>',
  shuffle: '<path d="M3.5 7.5h3.2c4.8 0 5.8 9 10.6 9h3M3.5 16.5h3.2c1.7 0 2.9-1.1 3.9-2.6M13.4 10.1c1-1.5 2.2-2.6 3.9-2.6h3M17.8 5l2.7 2.5L17.8 10M17.8 14l2.7 2.5-2.7 2.5"/>',
};

const svg = (name) => `<svg viewBox="0 0 24 24" focusable="false">${DRAW[name] || ''}</svg>`;

// An icon as HTML text, for templates. Always decorative: the button's own text or title says what it does.
export const ic = (name) => `<i class="ic ic-${name}" aria-hidden="true">${svg(name)}</i>`;

// Fill in the <i class="ic" data-ic="name"> placeholders written in index.html.
export function mountIcons(root = document) {
  root.querySelectorAll('[data-ic]').forEach((el) => {
    el.classList.add(`ic-${el.dataset.ic}`);
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = svg(el.dataset.ic);
  });
}
