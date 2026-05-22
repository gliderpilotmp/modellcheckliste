'use strict';

const APP_VERSION = '1.0.0';

// ── Service Worker & Update-Erkennung ────────────────────────────────────────
// Flow: new SW installs but waits → app shows update banner → user confirms
// → app sends SKIP_WAITING → SW activates → controllerchange → reload
let swReg = null;

if ('serviceWorker' in navigator) {
  window.addEventListener('load', async () => {
    try {
      swReg = await navigator.serviceWorker.register('./sw.js');

      // Auf Updates prüfen wenn App wieder sichtbar wird
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && swReg) swReg.update();
      });

      // Neuer SW gefunden → warten bis er "installed" ist
      swReg.addEventListener('updatefound', () => {
        const sw = swReg.installing;
        sw.addEventListener('statechange', () => {
          if (sw.state === 'installed' && navigator.serviceWorker.controller) {
            // Bestehende App läuft → neue Version wartet → Banner zeigen
            showUpdateStrip();
          }
        });
      });

      // App neu geladen während ein SW bereits wartet (z.B. Tab war offen)
      if (swReg.waiting && navigator.serviceWorker.controller) {
        showUpdateStrip();
      }

      // Nach skipWaiting() ändert sich der Controller → Seite neu laden
      let reloading = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!reloading) { reloading = true; location.reload(); }
      });

    } catch (err) {
      console.error('SW-Fehler:', err);
    }
  });
}

// ── Install Prompt (Android / Chrome) ───────────────────────────────────────
let deferredInstall = null;

window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  deferredInstall = e;
  if (!isStandalone()) {
    showInstallBanner();
    document.getElementById('installFab')?.classList.add('visible');
  }
});

window.addEventListener('appinstalled', () => {
  hideInstallBanner();
  showToast('App erfolgreich installiert!');
  deferredInstall = null;
});

// ── Hilfsfunktionen für Geräte-Erkennung ────────────────────────────────────
function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches ||
         window.navigator.standalone === true;
}

function isIOS() {
  // iPhone/iPad/iPod, incl. iPadOS (platform=MacIntel + touch)
  return /iP(hone|od|ad)/i.test(navigator.userAgent) ||
         (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

// ── Checklist-Daten ──────────────────────────────────────────────────────────
const ITEMS = [
  { id: 'i1', text: 'Registrierungsnummer des Betreibers ist am UA angebracht.' },
  { id: 'i2', text: 'Betriebsanweisungen bzw. Handbücher sind vorhanden.' },
  { id: 'i3', text: 'Reichweitentest für RC-Anlage gemäß den Angaben des Herstellers durchgeführt?' },
  { id: 'i4', text: 'Richtige Konfiguration des Senders / Bodenstation' },
  { id: 'i5', text: 'Ausreichend Betriebsmittel (genügend Treibstoff, vollgeladene Akkus, …) vorhanden.' },
  { id: 'i6', text: 'MTOM (max. Abflugmasse) ist im zulässigen Bereich.' },
  { id: 'i7', text: 'Fluggewichtsschwerpunkt ist im zulässigen Bereich.' },
  { id: 'i8', text: 'Die Sende- und Empfangsanlagen entsprechen den gesetzlichen Bestimmungen.' },
];

// ── Globals ──────────────────────────────────────────────────────────────────
let sigCanvas, sigCtx, drawing = false, lx = 0, ly = 0;

// ── DOMContentLoaded ─────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  buildChecklist();
  initSignature();
  setTodayDate();
  loadState();
  updateProgress();

  document.getElementById('form').addEventListener('input',  onFormChange);
  document.getElementById('form').addEventListener('change', onFormChange);
  document.getElementById('clearSig').addEventListener('click', clearSig);
  document.getElementById('exportBtn').addEventListener('click', exportPDF);
  document.getElementById('resetBtn').addEventListener('click', resetForm);

  // Update-Banner
  document.getElementById('btnUpdate').addEventListener('click', () => {
    if (swReg?.waiting) swReg.waiting.postMessage({ type: 'SKIP_WAITING' });
  });
  document.getElementById('btnDismissUpdate').addEventListener('click', () => {
    document.getElementById('updateStrip').classList.remove('visible');
  });

  // Android/Desktop Install-Banner
  document.getElementById('btnInstall').addEventListener('click', async () => {
    if (!deferredInstall) return;
    deferredInstall.prompt();
    const { outcome } = await deferredInstall.userChoice;
    if (outcome === 'accepted') hideInstallBanner();
    deferredInstall = null;
  });
  document.getElementById('btnDismiss').addEventListener('click', hideInstallBanner);

  // iOS Install-Sheet
  document.getElementById('btnDismissIos').addEventListener('click', hideIOSBanner);
  document.getElementById('btnNeverIos').addEventListener('click', dismissIOSForever);
  document.getElementById('iosBackdrop').addEventListener('click', hideIOSBanner);

  // iOS Install-Check mit kleiner Verzögerung (nach dem Rendern)
  if (!isStandalone() && isIOS()) checkIOSInstall();

  // FAB einrichten
  setupInstallFab();

  // Versionsnummer in Footer schreiben
  document.getElementById('appVersionLabel').textContent = `v${APP_VERSION}`;
});

function onFormChange() { updateProgress(); saveState(); }

// ── Checklist aufbauen ───────────────────────────────────────────────────────
function buildChecklist() {
  const container = document.getElementById('checklistItems');
  ITEMS.forEach((item, idx) => {
    const div = document.createElement('div');
    div.className = 'check-item';
    div.innerHTML = `
      <div class="check-item-text">
        <span class="check-item-nr">${idx + 1}.</span>${item.text}
      </div>
      <div class="jnna-row" role="group">
        <div class="jnna-btn j">
          <input type="radio" id="${item.id}_j" name="${item.id}" value="J">
          <label for="${item.id}_j">J</label>
        </div>
        <div class="jnna-btn n">
          <input type="radio" id="${item.id}_n" name="${item.id}" value="N">
          <label for="${item.id}_n">N</label>
        </div>
        <div class="jnna-btn na">
          <input type="radio" id="${item.id}_na" name="${item.id}" value="NA">
          <label for="${item.id}_na">NA</label>
        </div>
      </div>
      <input type="text" class="bemerkung" name="${item.id}_bem" placeholder="Bemerkung (optional)">
    `;
    container.appendChild(div);
  });
}

// ── Datum ────────────────────────────────────────────────────────────────────
function setTodayDate() {
  const el = document.getElementById('datum');
  if (!el.value) el.value = new Date().toISOString().slice(0, 10);
}

// ── Fortschritt ──────────────────────────────────────────────────────────────
function updateProgress() {
  const done = ITEMS.filter(item =>
    document.querySelector(`input[name="${item.id}"]:checked`)
  ).length;
  const pct = Math.round((done / ITEMS.length) * 100);
  document.getElementById('progressFill').style.width = pct + '%';
  document.getElementById('progressLabel').textContent = `${done} / ${ITEMS.length}`;
}

// ── Unterschrift ─────────────────────────────────────────────────────────────
function initSignature() {
  sigCanvas = document.getElementById('sigCanvas');
  sigCtx = sigCanvas.getContext('2d');
  resizeSig();
  window.addEventListener('resize', resizeSig);

  sigCanvas.addEventListener('mousedown',  e => startDraw(clientPos(e)));
  sigCanvas.addEventListener('mousemove',  e => { if (drawing) continueDraw(clientPos(e)); });
  sigCanvas.addEventListener('mouseup',    () => stopDraw());
  sigCanvas.addEventListener('mouseleave', () => stopDraw());

  sigCanvas.addEventListener('touchstart',  e => { e.preventDefault(); startDraw(touchPos(e)); },   { passive: false });
  sigCanvas.addEventListener('touchmove',   e => { e.preventDefault(); continueDraw(touchPos(e)); }, { passive: false });
  sigCanvas.addEventListener('touchend',    e => { e.preventDefault(); stopDraw(); },                { passive: false });
}

function resizeSig() {
  const dpr = window.devicePixelRatio || 1;
  const w = sigCanvas.parentElement.clientWidth;
  sigCanvas.width  = w * dpr;
  sigCanvas.height = 150 * dpr;
  sigCanvas.style.width  = w + 'px';
  sigCanvas.style.height = '150px';
  sigCtx.scale(dpr, dpr);
  sigCtx.strokeStyle = '#111';
  sigCtx.lineWidth   = 2;
  sigCtx.lineCap     = 'round';
  sigCtx.lineJoin    = 'round';
}

function clientPos(e) {
  const r = sigCanvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}
function touchPos(e) {
  const r = sigCanvas.getBoundingClientRect();
  const t = e.touches[0] || e.changedTouches[0];
  return { x: t.clientX - r.left, y: t.clientY - r.top };
}

function startDraw(p) {
  drawing = true; lx = p.x; ly = p.y;
  sigCtx.beginPath(); sigCtx.moveTo(lx, ly);
}
function continueDraw(p) {
  sigCtx.lineTo(p.x, p.y); sigCtx.stroke();
  lx = p.x; ly = p.y;
}
function stopDraw() { drawing = false; saveState(); }

function clearSig() {
  const dpr = window.devicePixelRatio || 1;
  sigCtx.clearRect(0, 0, sigCanvas.width / dpr, sigCanvas.height / dpr);
  saveState();
}

function sigIsBlank() {
  const d = sigCtx.getImageData(0, 0, sigCanvas.width, sigCanvas.height).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] > 0) return false;
  return true;
}

// ── Zustand speichern (localStorage) ─────────────────────────────────────────
function saveState() {
  try {
    const s = {};
    document.querySelectorAll('#form input:not([type=radio]), #form textarea')
      .forEach(el => { if (el.name) s[el.name] = el.value; });
    document.querySelectorAll('#form input[type=radio]:checked')
      .forEach(el => { s[el.name] = el.value; });
    s._sig = sigCanvas.toDataURL();
    localStorage.setItem('mfbo_v1', JSON.stringify(s));
  } catch (_) {}
}

function loadState() {
  try {
    const raw = localStorage.getItem('mfbo_v1');
    if (!raw) return;
    const s = JSON.parse(raw);
    Object.entries(s).forEach(([k, v]) => {
      if (k === '_sig') return;
      const el = document.querySelector(`#form [name="${k}"]:not([type=radio])`);
      if (el) { el.value = v; return; }
      const r = document.querySelector(`#form input[type=radio][name="${k}"][value="${v}"]`);
      if (r) r.checked = true;
    });
    if (s._sig && s._sig !== 'data:,') {
      const img = new Image();
      img.onload = () => {
        const dpr = window.devicePixelRatio || 1;
        sigCtx.drawImage(img, 0, 0, sigCanvas.width / dpr, sigCanvas.height / dpr);
      };
      img.src = s._sig;
    }
  } catch (_) {}
}

// ── Formular zurücksetzen ─────────────────────────────────────────────────────
function resetForm() {
  if (!confirm('Formular wirklich zurücksetzen? Alle Eingaben gehen verloren.')) return;
  document.getElementById('form').reset();
  clearSig();
  localStorage.removeItem('mfbo_v1');
  setTodayDate();
  updateProgress();
  showToast('Formular zurückgesetzt');
}

// ── Toast ─────────────────────────────────────────────────────────────────────
function showToast(msg, ms = 3200) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), ms);
}

// ── Update-Banner ─────────────────────────────────────────────────────────────
function showUpdateStrip() {
  document.getElementById('updateStrip').classList.add('visible');
}

// ── Android/Desktop Install-Banner ───────────────────────────────────────────
function showInstallBanner() {
  document.getElementById('installBanner').classList.add('visible');
}
function hideInstallBanner() {
  document.getElementById('installBanner').classList.remove('visible');
}

// ── iOS Install-Sheet ─────────────────────────────────────────────────────────
function checkIOSInstall() {
  // Nie zeigen wenn bereits installiert oder permanent abgelehnt
  if (localStorage.getItem('ios_never')) return;
  // Einmal pro Session zeigen (sessionStorage wird beim Tab-Schließen geleert)
  if (sessionStorage.getItem('ios_shown')) return;
  setTimeout(showIOSBanner, 1200);
}

function showIOSBanner() {
  const el = document.getElementById('iosBanner');
  el.classList.add('visible');
  el.removeAttribute('aria-hidden');
}

function hideIOSBanner() {
  document.getElementById('iosBanner').classList.remove('visible');
  sessionStorage.setItem('ios_shown', '1'); // erst beim nächsten Tab-Öffnen wieder
}

function dismissIOSForever() {
  document.getElementById('iosBanner').classList.remove('visible');
  localStorage.setItem('ios_never', '1');
}

// ── Floating Install Button ───────────────────────────────────────────────────
function setupInstallFab() {
  const fab = document.getElementById('installFab');
  if (isStandalone()) return; // bereits installiert → FAB ausblenden

  fab.addEventListener('click', () => {
    if (deferredInstall) {
      // Android/Chrome: nativen Prompt auslösen
      deferredInstall.prompt();
      deferredInstall.userChoice.then(({ outcome }) => {
        if (outcome === 'accepted') fab.classList.remove('visible');
        deferredInstall = null;
      });
    } else if (isIOS()) {
      showIOSBanner();
    }
  });

  // FAB sofort zeigen auf iOS (kein beforeinstallprompt verfügbar)
  if (isIOS() && !localStorage.getItem('ios_never')) {
    fab.classList.add('visible');
  }
  // Auf Android/Desktop: FAB erscheint wenn beforeinstallprompt feuert
  // (wird in dem Event-Listener gesetzt, s. unten)
}

// ── PDF Export ────────────────────────────────────────────────────────────────
async function exportPDF() {
  const modell = document.getElementById('modellname').value.trim();
  if (!modell) {
    showToast('Bitte zuerst den Modellnamen eingeben!');
    document.getElementById('modellname').focus();
    return;
  }

  const btn = document.getElementById('exportBtn');
  btn.disabled = true;
  btn.textContent = 'Wird erstellt …';

  try {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4' });
    const W  = doc.internal.pageSize.getWidth();
    const H  = doc.internal.pageSize.getHeight();
    const M  = 18;
    const CW = W - M * 2;

    // ── Header
    doc.setFillColor(0, 102, 204);
    doc.rect(0, 0, W, 32, 'F');
    doc.setFontSize(8);
    doc.setTextColor(180, 210, 255);
    doc.setFont('helvetica', 'normal');
    doc.text('MFBO – Modellflugplatzbetriebsordnung', M, 9);
    doc.setFontSize(13);
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.text('Erstflug-Checkliste', M, 18);
    doc.setFontSize(8.5);
    doc.setFont('helvetica', 'normal');
    doc.text('Betrieb von UAS gemäß Art. 16 VO (EU) 2019/947', M, 24.5);
    doc.setFontSize(7);
    doc.setTextColor(180, 210, 255);
    doc.text('Diese Checkliste ist für jedes Modell vor der Erstinbetriebnahme anzulegen. Veränderungen sind im Feld zu dokumentieren.', M, 30);

    // ── Info-Tabelle
    const betreiber  = document.getElementById('betreiber').value;
    const regNr      = document.getElementById('registriernummer').value;
    const hersteller = document.getElementById('hersteller').value;
    const anm        = document.getElementById('anmerkungen').value;
    const datumRaw   = document.getElementById('datum').value;
    const datum      = datumRaw ? datumRaw.split('-').reverse().join('.') : '';

    doc.autoTable({
      startY: 36,
      margin: { left: M, right: M },
      theme: 'grid',
      styles: {
        fontSize: 9,
        cellPadding: { top: 2.5, bottom: 2.5, left: 3, right: 3 },
        valign: 'middle',
        textColor: [30, 30, 30],
      },
      columnStyles: {
        0: { cellWidth: 44, fontStyle: 'bold', fillColor: [235, 244, 255], textColor: [0, 50, 120] },
        1: { cellWidth: CW - 44 },
      },
      body: [
        ['Betreiber',        betreiber],
        ['Registriernummer', regNr],
        ['Modellname',       modell],
        ['Hersteller',       hersteller],
        ['Anmerkungen',      anm],
        ['Datum',            datum],
      ],
    });

    let y = doc.lastAutoTable.finalY + 7;

    // ── Prüfliste
    const rows = ITEMS.map((item, i) => {
      const checked = document.querySelector(`input[name="${item.id}"]:checked`);
      const bem = document.querySelector(`input[name="${item.id}_bem"]`).value;
      const v = checked ? checked.value : '';
      return [
        `${i + 1}.  ${item.text}`,
        v === 'J'  ? 'J'  : '',
        v === 'N'  ? 'N'  : '',
        v === 'NA' ? 'NA' : '',
        bem,
      ];
    });

    doc.autoTable({
      startY: y,
      margin: { left: M, right: M },
      head: [['Prüfpunkt', 'J', 'N', 'NA', 'Bemerkung']],
      body: rows,
      theme: 'grid',
      headStyles: {
        fillColor: [0, 102, 204],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        halign: 'center',
        fontSize: 9,
        cellPadding: { top: 3, bottom: 3, left: 2, right: 2 },
      },
      styles: {
        fontSize: 8.5,
        cellPadding: { top: 3, bottom: 3, left: 2.5, right: 2.5 },
        valign: 'middle',
        textColor: [30, 30, 30],
      },
      columnStyles: {
        0: { cellWidth: CW - 55 },
        1: { cellWidth: 11, halign: 'center' },
        2: { cellWidth: 11, halign: 'center' },
        3: { cellWidth: 13, halign: 'center' },
        4: { cellWidth: 20 },
      },
      willDrawCell(data) {
        if (data.section !== 'body') return;
        const v  = String(data.cell.raw);
        const ci = data.column.index;
        if (ci === 1 && v === 'J') {
          data.cell.styles.fillColor  = [200, 230, 201];
          data.cell.styles.textColor  = [27, 94, 32];
          data.cell.styles.fontStyle  = 'bold';
        } else if (ci === 2 && v === 'N') {
          data.cell.styles.fillColor  = [255, 205, 210];
          data.cell.styles.textColor  = [183, 28, 28];
          data.cell.styles.fontStyle  = 'bold';
        } else if (ci === 3 && v === 'NA') {
          data.cell.styles.fillColor  = [236, 239, 241];
          data.cell.styles.textColor  = [55, 71, 79];
          data.cell.styles.fontStyle  = 'bold';
        }
      },
    });

    y = doc.lastAutoTable.finalY + 9;

    // ── Unterschrift
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(30, 30, 30);
    doc.text('Unterschrift Betreiber:', M, y);
    y += 3;

    if (!sigIsBlank()) {
      doc.addImage(sigCanvas.toDataURL('image/png'), 'PNG', M, y, 82, 28);
      doc.setDrawColor(100, 100, 100);
      doc.line(M, y + 30, M + 100, y + 30);
      y += 35;
    } else {
      doc.setDrawColor(100, 100, 100);
      doc.line(M, y + 20, M + 100, y + 20);
      y += 26;
    }

    // ── Legende
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(110, 110, 110);
    doc.text('Legende:  J = JA – in Ordnung  |  N = NEIN – nicht in Ordnung, keine Starterlaubnis  |  NA = Nicht anwendbar', M, y);
    doc.text('MTOM = Maximum Take-off Mass (maximale Abflugmasse)', M, y + 4.5);

    // ── Fußzeile
    doc.setFontSize(7);
    doc.setTextColor(170, 170, 170);
    doc.text(`Erstellt: ${new Date().toLocaleString('de-AT')}`, M, H - 12);
    doc.text('MFBO Erstflug-Checkliste', W - M, H - 12, { align: 'right' });
    doc.text(`Autor: Martin Pirker  |  gliderpilotmp@gmail.com  |  Version ${APP_VERSION}`, M, H - 7);

    // ── Speichern
    const safe = modell.replace(/[^\wäöüÄÖÜß \-]/g, '_').replace(/\s+/g, '_');
    doc.save(`${safe}.pdf`);
    showToast(`✓  ${safe}.pdf gespeichert`);

  } catch (err) {
    console.error(err);
    showToast('PDF-Fehler: ' + err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'PDF exportieren';
  }
}
