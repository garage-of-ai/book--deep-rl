(function () {
  "use strict";

  var root = document.documentElement;
  var body = document.body;
  var $ = function (id) { return document.getElementById(id); };
  var bar = $("bar"), toc = $("toc"), display = $("display"), peek = $("peek");
  var tocButton = $("toc-button"), displayButton = $("display-button");
  var returnButton = $("return"), zoom = $("zoom"), running = $("running"), cover = $("cover");
  var pages = Array.from(document.querySelectorAll(".chapter"));

  var store = {
    get: function (key) {
      try { return JSON.parse(localStorage.getItem("deep-rl:" + key)); } catch (e) { return null; }
    },
    set: function (key, value) {
      try { localStorage.setItem("deep-rl:" + key, JSON.stringify(value)); } catch (e) { /* bộ nhớ bị chặn */ }
    }
  };

  /* Vị trí đọc được ghi theo đoạn văn, nên đổi cỡ chữ hay xoay máy vẫn đúng chỗ. */
  var LINE = 72;
  function readingPlace() {
    if (pages[0].getBoundingClientRect().top > LINE) return null;
    var x = window.innerWidth / 2;
    for (var y = LINE; y < window.innerHeight; y += 24) {
      var hit = document.elementsFromPoint(x, y).find(function (n) { return n.closest(".chapter"); });
      var el = hit && hit.closest("p[id], figure[id], li[id], section[id], details[id]");
      if (el && !el.matches("section")) {
        var box = el.getBoundingClientRect();
        return { id: el.id, at: (LINE - box.top) / box.height };
      }
    }
    return null;
  }
  function goTo(place) {
    var el = place && $(place.id);
    if (!el) return;
    var box = el.getBoundingClientRect();
    window.scrollTo(0, window.scrollY + box.top + box.height * place.at - LINE);
  }
  function keepPlace(change) {
    var place = readingPlace();
    closePeek();
    change();
    goTo(place);
  }

  /* Hiển thị */
  var settings = store.get("display") || {};
  var size = $("size");
  function showSize() { $("size-value").textContent = size.value; }
  size.value = parseFloat(getComputedStyle(root).getPropertyValue("--text-size"));
  showSize();
  size.addEventListener("input", function () {
    keepPlace(function () { root.style.setProperty("--text-size", size.value + "px"); });
    settings.size = Number(size.value);
    store.set("display", settings);
    showSize();
  });
  display.querySelectorAll('input[type="radio"]').forEach(function (input) {
    var name = input.name;
    input.checked = input.value === (settings[name] || (name === "font" ? "latex" : ""));
    input.addEventListener("change", function () {
      settings[name] = input.value;
      store.set("display", settings);
      function apply() {
        if (input.value) root.dataset[name] = input.value; else delete root.dataset[name];
      }
      if (name === "font") {
        var place = readingPlace();
        apply();
        /* Phông mới có thể chưa tải xong, nên chỉnh lại vị trí thêm một lần. */
        goTo(place);
        document.fonts.ready.then(function () { goTo(place); });
      } else apply();
    });
  });

  /* Thanh mục lục và bảng hiển thị */
  function toggle(panel, button, open) {
    if (panel.hidden === !open) return;
    function apply() {
      panel.hidden = !open;
      button.setAttribute("aria-expanded", String(open));
      if (panel === toc) body.classList.toggle("toc-open", open);
    }
    if (panel === toc) keepPlace(apply); else apply();
  }
  /* Thanh mục lục bắt đầu từ chương 1: cuộn lên bìa thì nó trôi xuống theo, không đè lên bìa */
  var firstPage = document.querySelector(".chapter");
  function placeToc() {
    toc.style.top = Math.max(bar.offsetHeight, firstPage.getBoundingClientRect().top) + "px";
  }
  function reveal(panel, el) {
    if (!el || panel.hidden) return;
    var a = el.getBoundingClientRect(), b = panel.getBoundingClientRect();
    /* Khối chương đang mở dính ở mép trên, nên chừa chỗ cho nó. */
    if (a.top < b.top + 96 || a.bottom > b.bottom - 72) panel.scrollTop += a.top - b.top - b.height * 0.35;
  }
  tocButton.addEventListener("click", function () {
    toggle(display, displayButton, false);
    /* Còn ở bìa hay trang mục lục thì chưa có chỗ cho thanh bên: đưa đến mục lục toàn sách */
    if (firstPage.getBoundingClientRect().top > window.innerHeight / 2) {
      $("contents").scrollIntoView();
      return;
    }
    toggle(toc, tocButton, toc.hidden);
    placeToc();
    reveal(toc, toc.querySelector(".sections [aria-current]") || toc.querySelector("[aria-current]"));
  });
  displayButton.addEventListener("click", function () {
    toggle(display, displayButton, display.hidden);
  });

  /* Màn hình đủ rộng thì mục lục không che chữ, nên cứ để mở. */
  var roomForToc = window.matchMedia("(min-width: 1240px)");
  document.addEventListener("click", function (e) {
    var t = e.target;
    if (!display.contains(t) && !bar.contains(t)) toggle(display, displayButton, false);
    if (!roomForToc.matches && !toc.contains(t) && !bar.contains(t)) toggle(toc, tocButton, false);
    if (!peek.hidden && !peek.contains(t) && !t.closest("a.cite, a.note")) closePeek();
  });
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape" || zoom.open) return;
    if (!peek.hidden) {
      var source = peekSource;
      closePeek();
      source.focus({ preventScroll: true });
      return;
    }
    [[display, displayButton], [toc, tocButton]].some(function (pair) {
      if (pair[0].hidden) return false;
      toggle(pair[0], pair[1], false);
      pair[1].focus();
      return true;
    });
  });
  function followed(e) {
    var link = e.target.closest("a");
    if (!link) return;
    var toContents = link.hash === "#contents";
    if (toContents) origin = readingPlace();
    returnButton.hidden = !(toContents && origin);
    openDetails(linkTarget(link));
    if (!roomForToc.matches) toggle(toc, tocButton, false);
  }
  toc.addEventListener("click", followed);

  /* Mũi tên trên khối chương: xem các mục của chương đó mà không rời chỗ đang đọc */
  var items = Array.from(toc.querySelectorAll(".side-chapter"));
  function openItem(item, open) {
    item.querySelector(".sections").hidden = !open;
    item.querySelector("button").setAttribute("aria-expanded", String(open));
  }
  items.forEach(function (item) {
    var button = item.querySelector("button");
    button.addEventListener("click", function () {
      openItem(item, button.getAttribute("aria-expanded") === "false");
    });
  });
  $("contents").addEventListener("click", followed);

  var expand = $("expand");
  if (expand) expand.addEventListener("click", function () {
    var all = Array.from(document.querySelectorAll("details.entry"));
    var open = all.some(function (d) { return !d.open; });
    all.forEach(function (d) { d.open = open; });
    expand.textContent = open ? "Thu gọn" : "Mở tất cả";
  });

  /* Trích dẫn và chú thích mở ngay cạnh chữ, không rời chỗ đang đọc */
  var peekSource = null;
  function closePeek() { peek.hidden = true; peekSource = null; }
  function openPeek(link, source) {
    peek.textContent = "";
    source.childNodes.forEach(function (n) { peek.appendChild(n.cloneNode(true)); });
    peek.querySelectorAll("[id]").forEach(function (n) { n.removeAttribute("id"); });
    peek.hidden = false;
    peek.scrollTop = 0;
    var rects = link.getClientRects(), box = rects[rects.length - 1];
    var width = peek.offsetWidth, height = peek.offsetHeight;
    var left = Math.min(Math.max(16, box.left + box.width / 2 - width / 2), root.clientWidth - width - 16);
    var top = box.bottom + 8;
    if (top + height > window.innerHeight - 8 && box.top - height - 8 > 8) top = box.top - height - 8;
    peek.style.left = left + window.scrollX + "px";
    peek.style.top = top + window.scrollY + "px";
    peekSource = link;
    peek.focus({ preventScroll: true });
  }
  function openDetails(el) {
    var d = el && el.closest("details");
    if (d) d.open = true;
  }
  function linkTarget(link) { return $(decodeURIComponent(link.hash.slice(1))); }

  var origin = null;
  document.addEventListener("click", function (e) {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    var link = e.target.closest('.chapter a[href^="#"], .peek a[href^="#"]');
    var target = link && linkTarget(link);
    if (!target) return;
    if (link.matches(".cite, .note")) {
      e.preventDefault();
      if (peekSource === link) closePeek();
      else openPeek(peek.contains(link) ? peekSource : link, target);
      return;
    }
    closePeek();
    origin = readingPlace();
    openDetails(target);
    returnButton.hidden = !origin;
  });
  returnButton.addEventListener("click", function () {
    returnButton.hidden = true;
    goTo(origin);
  });

  /* Phóng to hình */
  document.querySelectorAll("figure img").forEach(function (img) {
    img.tabIndex = 0;
    img.setAttribute("role", "button");
    function open() {
      var big = img.cloneNode();
      ["id", "tabindex", "role", "loading"].forEach(function (a) { big.removeAttribute(a); });
      zoom.replaceChildren(big);
      zoom.showModal();
    }
    img.addEventListener("click", open);
    img.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); }
    });
  });
  zoom.addEventListener("click", function () { zoom.close(); });

  /* Khi cuộn: cập nhật tên mục, đánh dấu trong mục lục, ghi vị trí đọc */
  var links = Array.from(toc.querySelectorAll(".sections a"));
  var marks = links.map(linkTarget);
  var current = -2, currentPage = null, timer = 0, ticking = false, ready = false;

  /* Phần tử cuối cùng có mép trên đã đi qua vạch đọc. Danh sách xếp theo thứ tự trong sách. */
  function lastAbove(list, line) {
    var lo = 0, hi = list.length;
    while (lo < hi) {
      var mid = (lo + hi) >> 1;
      if (list[mid].getBoundingClientRect().top <= line) lo = mid + 1; else hi = mid;
    }
    return lo - 1;
  }
  function showChapter(page) {
    currentPage = page;
    items.forEach(function (item) {
      var here = Boolean(page) && item.dataset.chapter === page.dataset.chapter;
      var link = item.querySelector(".block a");
      openItem(item, here);
      if (here) link.setAttribute("aria-current", "true"); else link.removeAttribute("aria-current");
    });
  }
  function showSection(at, page) {
    current = at;
    var here = at >= 0 && page && page.contains(marks[at]) ? links[at] : null;
    var parent = here && here.closest("ol").closest("li");
    var section = parent ? parent.querySelector("a") : here;
    links.forEach(function (a) {
      a.classList.toggle("here", Boolean(here) && (a === here || a === section));
      if (a === here) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current");
    });
    running.textContent = section ? linkTarget(section).dataset.title : page ? page.dataset.title : "";
    reveal(toc, here || toc.querySelector("[aria-current]"));
  }
  function update() {
    ticking = false;
    placeToc();
    body.classList.toggle("on-cover", window.scrollY < cover.offsetHeight - bar.offsetHeight);
    var line = window.innerHeight * 0.3;
    var page = pages[lastAbove(pages, line)] || null;
    var at = lastAbove(marks, line);
    var changed = page !== currentPage;
    if (changed || current === -2) showChapter(page);
    if (changed || at !== current) showSection(at, page);
    clearTimeout(timer);
    if (ready) timer = setTimeout(function () { store.set("place", readingPlace()); }, 250);
  }
  window.addEventListener("scroll", function () {
    if (!ticking) { ticking = true; requestAnimationFrame(update); }
  }, { passive: true });
  window.addEventListener("resize", closePeek);
  window.addEventListener("resize", placeToc);

  /* In ra giấy thì mở hết tài liệu tham khảo */
  window.addEventListener("beforeprint", function () {
    document.querySelectorAll("details").forEach(function (d) { d.open = true; });
  });

  /* Mở lại đúng chỗ đọc dở */
  var nav = performance.getEntriesByType("navigation")[0];
  var resume = !location.hash || (nav && nav.type === "reload");
  if (resume) history.scrollRestoration = "manual";
  document.fonts.ready.then(function () {
    if (resume) goTo(store.get("place"));
    requestAnimationFrame(function () {
      history.scrollRestoration = "auto";
      ready = true;
      update();
    });
  });
})();

/* Sơ đồ vẽ sẵn cho chữ tiếng Anh: chỉnh những nhãn tiếng Việt bị tràn ô hoặc đè nhau. */
/* Đo lại mỗi khi có phông mới tải xong, vì bề rộng chữ phụ thuộc vào phông. */
function fitDiagrams() {
  document.querySelectorAll("svg.ltx_picture").forEach(svg => {
    svg.querySelectorAll(".ltx_foreignobject_content").forEach(el => el.removeAttribute("style"));
    fitDiagram(svg);
  });
}
addEventListener("load", () => document.fonts.ready.then(fitDiagrams));
document.fonts.addEventListener("loadingdone", fitDiagrams);

function fitDiagram(svg) {
  const ctm = svg.getScreenCTM();
  if (!ctm) return;
  const inverse = ctm.inverse();
  const rect = el => {
    const b = el.getBoundingClientRect();
    const a = new DOMPoint(b.left, b.top).matrixTransform(inverse);
    const c = new DOMPoint(b.right, b.bottom).matrixTransform(inverse);
    return { x: a.x, y: a.y, w: c.x - a.x, h: c.y - a.y, cx: (a.x + c.x) / 2, cy: (a.y + c.y) / 2 };
  };
  const boxes = [...svg.querySelectorAll("path, rect")].map(rect).filter(b => b.w > 30 && b.h > 14 && b.h < 140);
  const labels = [...svg.querySelectorAll("foreignObject")].map(fo => {
    const el = fo.querySelector(".ltx_foreignobject_content");
    if (!el || !el.textContent.trim()) return null;
    const r = rect(el), width = +fo.getAttribute("width") || r.w, px = r.x + Math.min(width, r.w) / 2;
    const box = boxes.filter(b => px > b.x && px < b.x + b.w && r.cy > b.y && r.cy < b.y + b.h)
      .sort((a, b) => a.w * a.h - b.w * b.h)[0];
    return { el, r, width, box, size: parseFloat(getComputedStyle(el).fontSize), upright: r.h < r.w * 2 };
  }).filter(Boolean);

  const move = (l, dx, dy) => {
    const s = getComputedStyle(l.el);
    l.el.style.marginLeft = parseFloat(s.marginLeft) + dx + "px";
    l.el.style.marginTop = parseFloat(s.marginTop) + dy + "px";
  };

  // Đoạn văn dài trong một khung lớn: cho xuống dòng.
  const prose = labels.filter(l => l.width > 200 && (l.r.w > l.width || (l.box && l.r.x + l.r.w > l.box.x + l.box.w - 8)));
  prose.forEach(l => Object.assign(l.el.style, { whiteSpace: "normal", width: l.width - 2 * Math.max(0, l.r.x - (l.box ? l.box.x : l.r.x)) + "px", lineHeight: "1.45", marginTop: "0" }));

  const spills = l => l.box && !prose.includes(l) && (l.r.x < l.box.x + 2 || l.r.x + l.r.w > l.box.x + l.box.w - 2);
  const stacked = (a, b) => a.upright && b.upright && Math.abs(a.r.cy - b.r.cy) > 2 && Math.abs(a.r.cy - b.r.cy) < 11 &&
    a.r.x < b.r.x + b.r.w && b.r.x < a.r.x + a.r.w;
  const inline = (a, b) => Math.abs(a.r.cy - b.r.cy) <= 2 && a.r.x < b.r.x && a.r.x + a.r.w > b.r.x + 1;
  const crowded = prose.length || labels.some(a => spills(a) || labels.some(b => stacked(a, b) || inline(a, b)));
  if (!crowded) return;

  // Nhãn đứng ngoài nhưng chạy lấn vào ô bên phải: thu nhỏ cho vừa chỗ trống.
  const room = l => Math.min(...boxes.filter(b => b !== l.box && b.x > l.r.x + l.r.w / 2 && b.x < l.r.x + l.r.w &&
    l.r.cy > b.y && l.r.cy < b.y + b.h).map(b => b.x - 5 - l.r.x));
  const bad = new Set(labels.filter(spills).map(l => l.box));
  labels.forEach(l => {
    if (prose.includes(l)) return;
    // Nhãn đứng dọc phải ngắn để không chạm ô phía trên.
    let size = l.upright ? Math.min(l.size, 10.4) : 8;
    const natural = l.r.w * size / l.size;
    if (bad.has(l.box)) size *= Math.min(1, (l.box.w - 6) / natural);
    if (!l.box && room(l) < natural) size *= room(l) / natural;
    l.el.style.fontSize = size + "px";
  });
  labels.forEach(l => {
    const before = l.r;
    l.r = rect(l.el);
    if (prose.includes(l)) return;
    const dx = bad.has(l.box) ? l.box.cx - l.r.cx : l.upright ? (room(before && { ...l, r: before }) < before.w ? before.x - l.r.x : 0) : before.cx - l.r.cx;
    if (dx) { move(l, dx, 0); l.r = rect(l.el); }
  });

  // Giãn các dòng chữ còn chồng lên nhau.
  const lines = labels.filter(l => l.upright).sort((a, b) => a.r.cy - b.r.cy);
  lines.forEach((a, i) => lines.slice(i + 1).forEach(b => {
    const gap = b.r.cy - a.r.cy;
    if (gap > 2 && gap < 11.5 && a.r.x < b.r.x + b.r.w && b.r.x < a.r.x + a.r.w) {
      const push = (11.5 - gap) / 2;
      move(a, 0, -push); move(b, 0, push);
      a.r.cy -= push; b.r.cy += push;
    }
  }));

  // Hai đoạn trên cùng một dòng: đo lại rồi đẩy đoạn sau sang phải.
  lines.forEach(left => lines.forEach(right => {
    const a = rect(left.el), b = rect(right.el);
    const over = a.x + a.w - b.x;
    if (left !== right && Math.abs(a.cy - b.cy) <= 2 && a.x < b.x && over > 1) move(right, over + 2, 0);
  }));
}

/* Đánh dấu các mục danh sách "cốt lõi" đầu chương để trình bày dạng giấy nhớ (không đổi nội dung) */
(function () {
  document.querySelectorAll("section.chapter").forEach(function (ch) {
    for (var e = ch.firstElementChild; e; e = e.nextElementSibling) {
      if (e.tagName !== "SECTION") continue;
      if (!/^Sx/.test(e.id)) break;
      var kids = Array.prototype.filter.call(e.children, function (c) { return c.tagName !== "H3"; });
      if (kids.length === 1 && kids[0].querySelector(":scope > ul.ltx_itemize") && kids[0].children.length === 1) e.classList.add("note");
      else break;
    }
  });
})();
