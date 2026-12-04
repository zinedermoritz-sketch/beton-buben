/* St. Cobble Dorfbau — eigene Icons (SVG, keine Emojis)
 * Alle Icons sind auf einem 24x24-Raster gezeichnet, nur Linien, einfärbbar
 * über "currentColor". Benutzung:  ic("hammer")  oder  ic("hammer", 20)
 */
(function (root) {
  "use strict";

  // Pfad-Strings; "<c>" markiert Kreise/Rechtecke als fertiges SVG-Fragment.
  const P = {
    // ----- Navigation -----
    home: "M3 11l9-8 9 8M5 9.5V20h5v-6h4v6h5V9.5",
    tasks: "M9 4h6a1 1 0 0 1 1 1v1H8V5a1 1 0 0 1 1-1zM8 6H6a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V7a1 1 0 0 0-1-1h-2M9 12h6M9 16h4",
    clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2",
    cart: "M3 4h2l2.4 11h10.2l2-8H6.2M9 19.5a1.5 1.5 0 1 0 0 .01M17 19.5a1.5 1.5 0 1 0 0 .01",
    calendar: "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM3 10h18M8 3v4M16 3v4",
    folder: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
    history: "M3 12a9 9 0 1 0 2.6-6.4L3 8M3 3v5h5M12 7v5l3 2",
    trophy: "M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 21h8M10 17h4",
    chart: "M4 4v16h16M8 16v-5M12 16V8M16 16v-3",
    book: "M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11M9 8h6",
    gear: "M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM19.4 13a7.7 7.7 0 0 0 0-2l2-1.5-2-3.4-2.3.9a7.6 7.6 0 0 0-1.7-1L15 3.5h-4l-.4 2.5a7.6 7.6 0 0 0-1.7 1l-2.3-.9-2 3.4L6.6 11a7.7 7.7 0 0 0 0 2l-2 1.5 2 3.4 2.3-.9a7.6 7.6 0 0 0 1.7 1l.4 2.5h4l.4-2.5a7.6 7.6 0 0 0 1.7-1l2.3.9 2-3.4z",
    bell: "M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 21h4",
    menu: "M4 6h16M4 12h16M4 18h16",
    logout: "M10 4H5v16h5M15 8l4 4-4 4M19 12H9",

    // ----- Aufgabenarten -----
    hammer: "M5 4h14v6H5zM12 10v11",
    sprout: "M12 21V10M12 10c0-3 2-5.5 6-5.5 0 3.5-2.5 5.5-6 5.5zM12 14c0-2.5-1.8-4.5-5-4.5 0 3 2 4.5 5 4.5z",
    shapes: "M4 4h7v7H4zM17.5 4a3.5 3.5 0 1 0 .01 0M7.5 13l4 7h-8zM14 14h6v6h-6z",

    // ----- Allgemein -----
    cube: "M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9",
    layers: "M12 3l9 5-9 5-9-5zM3 12.5l9 5 9-5M3 16.5l9 5 9-5",
    blueprint: "M4 4h16v16H4zM4 9.3h16M4 14.7h16M9.3 4v16M14.7 4v16",
    coin: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9z",
    timer: "M12 5a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 9v4l2 2M9.5 2h5",
    hourglass: "M6 3h12M6 21h12M7 3v3.5a5 5 0 0 0 2 4L10.5 12 9 13.5a5 5 0 0 0-2 4V21M17 3v3.5a5 5 0 0 1-2 4L13.5 12l1.5 1.5a5 5 0 0 1 2 4V21",
    pause: "M8.5 5v14M15.5 5v14",
    play: "M7 4.5l12 7.5-12 7.5z",
    check: "M5 12.5l4.5 4.5L19 7",
    "check-circle": "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 12.5l3 3 5-6",
    x: "M6 6l12 12M18 6L6 18",
    "x-circle": "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9 9l6 6M15 9l-6 6",
    trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
    link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
    swap: "M4 8h14l-3-3M20 16H6l3 3",
    "chevron-down": "M6 9l6 6 6-6",
    "chevron-up": "M6 15l6-6 6 6",
    "chevron-left": "M15 6l-6 6 6 6",
    "chevron-right": "M9 6l6 6-6 6",
    download: "M12 4v11M7 11l5 5 5-5M5 20h14",
    upload: "M12 16V5M7 9l5-5 5 5M5 20h14",
    paperclip: "M20 11l-8.5 8.5a5 5 0 0 1-7-7L13 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L14 7",
    info: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v6M12 7.6v.4",
    message: "M4 5h16v11H9l-5 4z",
    plus: "M12 5v14M5 12h14",
    edit: "M4 20l1-4L16 5l3 3L8 19zM14 7l3 3",
    pin: "M12 21s-7-6-7-11a7 7 0 0 1 14 0c0 5-7 11-7 11zM12 7.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z",
    user: "M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21a8 8 0 0 1 16 0",
    users: "M9 5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM2.5 20a6.5 6.5 0 0 1 13 0M17 6.5a2.5 2.5 0 1 1 0 5M17.5 14.2a5 5 0 0 1 4 5.3",
    "user-plus": "M9 5a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM2 21a7 7 0 0 1 14 0M19 8v6M16 11h6",
    star: "M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-3-5.4 3 1.1-6L3.2 9.4l6.1-.8z",
    file: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h4",
    image: "M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM4 16l5-5 4 4 3-3 4 4M15 8.5a.5.5 0 1 0 .01 0",
    archive: "M4 4h16v4H4zM5 8v12h14V8M10 12h4",
    arrow: "M5 12h14M13 6l6 6-6 6",
    refresh: "M20 11a8 8 0 0 0-14-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14 4l2-2M20 20v-5h-5",
    search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
    dot: "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
    week: "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM3 10h18M7 14h2M11 14h2M15 14h2M7 17h2M11 17h2M8 3v4M16 3v4",
    pulse: "M3 12h4l3-8 4 16 3-8h4",
    rotate: "M20 12a8 8 0 1 1-2.5-5.8M20 4v5h-5",
    cube3d: "M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9",

    // ----- Avatare / Abzeichen -----
    pickaxe: "M3 10c1-5 17-5 18 0M12 6.5V21",
    axe: "M6 21l8-14M10 3.500c4.500-1.500 8 0 10 3.500-3 3-6.500 4.500-9.500 3.500z",
    hardhat: "M2 17.500h20M4 17.500a8 8 0 0 1 16 0M12 9.500V6M9 11.500v6M15 11.500v6",
    shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z",
    bulb: "M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z",
    castle: "M4 21V7h3v2h2V7h6v2h2V7h3v14zM10 21v-4a2 2 0 0 1 4 0v4",
    flame: "M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-9z",
    gem: "M6 4h12l4 5-10 12L2 9zM2 9h20M9 4l-2 5 5 12 5-12-2-5",
    anvil: "M3 6h13c0 3-2 4.5-4.500 4.500V14h3v3H7v-3h3v-3.500C7 10.500 4.500 9 3 6zM16 6h5c0 2-2 3.500-4 4",
    crown: "M3 18h18M4 18L3 7l5 4 4-6 4 6 5-4-1 11",
    sword: "M20 4l-1.500 5L10 17.500 6.500 14 15 5.500zM9 11.500l4 4M6 18l-3 3",
    house: "M3 11l9-8 9 8M5 9.500V20h14V9.500M10 20v-6h4v6",
    tower: "M8 21V8l-1-2V3h3v2h4V3h3v3l-1 2v13zM12 21v-4",
  };

  function ic(name, size, extra) {
    const d = P[name] || P.dot;
    const s = size || 18;
    return `<svg class="ic${extra ? " " + extra : ""}" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
  }

  // Alle <i data-ic="name" data-s="20"></i> in einem Container ersetzen.
  function hydrate(rootEl) {
    (rootEl || document).querySelectorAll("i[data-ic]").forEach((el) => {
      el.outerHTML = ic(el.dataset.ic, Number(el.dataset.s) || 18, el.className);
    });
  }

  const out = { ic, hydrate, NAMES: Object.keys(P), AVATARE: ["cube", "hammer", "pickaxe", "axe", "hardhat", "shield", "bulb", "castle", "trophy", "star", "flame", "sprout", "gem", "anvil", "crown", "sword"] };
  if (typeof module !== "undefined" && module.exports) module.exports = out;
  else { root.ic = ic; root.Icons = out; }
})(typeof window !== "undefined" ? window : globalThis);
