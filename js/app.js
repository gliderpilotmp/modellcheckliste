'use strict';

const APP_VERSION = '1.0.0';

// ── Service Worker ──────────────────────────────────────────────────────────
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () =>
    navigator.serviceWorker.register('./sw.js').catch(() => {})
  );
}

// ── Data ────────────────────────────────────────────────────────────────────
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

// ── Globals ─────────────────────────────────────────────────────────────────
let sigCanvas, sigCtx, drawing = false, lx = 0, ly = 0;
let deferredInstall = null;

// ── Init ────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  buildChecklist();
  initSignature();
  setTodayDate();
  loadState();
  updateProgress();

  document.getElementById('form').addEventListener('input', onFormChange);
  document.getElementById('form').addEventListener('change', onFormChange);
  document.getElementById('clearSig').addEventListener('click', clearSig);
  document.getElementById('exportBtn').addEventListener('click', exportPDF);
  document.getElementById('resetBtn').addEventListener('click', resetForm);

  // PWA install prompt
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredInstall = e;
    document.getElementById('installBanner').classList.add('visible');
  });
  document.getElementById('btnInstall').addEventListener('click', async () => {
    if (!deferredInstall) return;
    deferredInstall.prompt();
    const { outcome } = await deferredInstall.userChoice;
    if (outcome === 'accepted') document.getElementById('installBanner').classList.remove('visible');
    deferredInstall = null;
  });
  document.getElementById('btnDismiss').addEventListener('click', () => {
    document.getElementById('installBanner').classList.remove('visible');
  });
});

function onFormChange() { updateProgress(); saveState(); }

// ── Build checklist ──────────────────────────────────────────────────────────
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

// ── Date ────────────────────────────────────────────────────────────────────
function setTodayDate() {
  const el = document.getElementById('datum');
  if (!el.value) el.value = new Date().toISOString().slice(0, 10);
}

// ── Progress ─────────────────────────────────────────────────────────────────
function updateProgress() {
  const done = ITEMS.filter(item =>
    document.querySelector(`input[name="${item.id}"]:checked`)
  ).length;
  const pct = Math.round((done / ITEMS.length) * 100);
  document.getElementById('progressFill').style.width = pct + '%';
  document.getElementById('progressLabel').textContent = `${done} / ${ITEMS.length}`;
}

// ── Signature ────────────────────────────────────────────────────────────────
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

// ── State persistence ────────────────────────────────────────────────────────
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

// ── Reset ────────────────────────────────────────────────────────────────────
function resetForm() {
  if (!confirm('Formular wirklich zurücksetzen? Alle Eingaben gehen verloren.')) return;
  document.getElementById('form').reset();
  clearSig();
  localStorage.removeItem('mfbo_v1');
  setTodayDate();
  updateProgress();
  showToast('Formular zurückgesetzt');
}

// ── Toast ────────────────────────────────────────────────────────────────────
function showToast(msg, ms = 3200) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), ms);
}

// ── PDF Export ───────────────────────────────────────────────────────────────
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

    // ── Info table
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
        ['Betreiber',          betreiber],
        ['Registriernummer',   regNr],
        ['Modellname',         modell],
        ['Hersteller',         hersteller],
        ['Anmerkungen',        anm],
        ['Datum',              datum],
      ],
    });

    let y = doc.lastAutoTable.finalY + 7;

    // ── Checklist table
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
        const v = String(data.cell.raw);
        const ci = data.column.index;
        if (ci === 1 && v === 'J') {
          data.cell.styles.fillColor = [200, 230, 201];
          data.cell.styles.textColor = [27, 94, 32];
          data.cell.styles.fontStyle = 'bold';
        } else if (ci === 2 && v === 'N') {
          data.cell.styles.fillColor = [255, 205, 210];
          data.cell.styles.textColor = [183, 28, 28];
          data.cell.styles.fontStyle = 'bold';
        } else if (ci === 3 && v === 'NA') {
          data.cell.styles.fillColor = [236, 239, 241];
          data.cell.styles.textColor = [55, 71, 79];
          data.cell.styles.fontStyle = 'bold';
        }
      },
    });

    y = doc.lastAutoTable.finalY + 9;

    // ── Signature
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(30, 30, 30);
    doc.text('Unterschrift Betreiber:', M, y);
    y += 3;

    if (!sigIsBlank()) {
      const imgData = sigCanvas.toDataURL('image/png');
      doc.addImage(imgData, 'PNG', M, y, 82, 28);
      doc.setDrawColor(100, 100, 100);
      doc.line(M, y + 30, M + 100, y + 30);
      y += 35;
    } else {
      doc.setDrawColor(100, 100, 100);
      doc.line(M, y + 20, M + 100, y + 20);
      y += 26;
    }

    // ── Legend
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(110, 110, 110);
    doc.text('Legende:  J = JA – in Ordnung  |  N = NEIN – nicht in Ordnung, keine Starterlaubnis  |  NA = Nicht anwendbar', M, y);
    doc.text('MTOM = Maximum Take-off Mass (maximale Abflugmasse)', M, y + 4.5);

    // ── Footer
    doc.setFontSize(7);
    doc.setTextColor(170, 170, 170);
    doc.text(`Erstellt: ${new Date().toLocaleString('de-AT')}`, M, H - 12);
    doc.text('MFBO Erstflug-Checkliste', W - M, H - 12, { align: 'right' });
    doc.text(`Autor: Martin Pirker  |  gliderpilotmp@gmail.com  |  Version ${APP_VERSION}`, M, H - 7);

    // ── Save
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
