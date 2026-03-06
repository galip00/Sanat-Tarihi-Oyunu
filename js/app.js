'use strict';
/* ═══════════════════════════════════════════════════════════════════
   Sonsuz Sanat Bilgi Yarışması — js/app.js
   Her oturum farklı: rastgele N eser, her biri için 1 soru.
   Fisher-Yates karıştırma, dinamik ilerleme çubuğu, tam çalışır.
═══════════════════════════════════════════════════════════════════ */

// ── Ayarlar ──────────────────────────────────────────────────────────
const CFG = {
  dataURL:       'data/artworks.json',
  boardKey:      'artTrivia_v3_board',
  maxBoard:      20,
  maxRounds:     20,   // Oyun başına seçilen maksimum eser sayısı
};

// ── Durum (her oyun başında sıfırlanır) ──────────────────────────────
function makeState() {
  return {
    artworks:     [],   // JSON'dan yüklenen tüm eserler
    rounds:       [],   // [{artwork, question}] — bu oturumun soruları
    ri:           0,    // Mevcut tur indeksi
    score:        0,    // Doğru cevap sayısı
    answers:      [],   // [{artwork, question, chosen, ok}]
    savedToBoard: false,
  };
}
let S = makeState();

// ── Soru Şablonları (JSON'dan gelen 3 tip) ───────────────────────────
const Q_DEFS = [
  { key: 'artist',  label: 'Bu eserin sanatçısı kimdir?',           icon: '🎨' },
  { key: 'period',  label: 'Bu eser hangi sanat dönemine aittir?',  icon: '🏛️' },
  { key: 'region',  label: 'Bu eser hangi ülke veya bölgeye aittir?', icon: '🌍' },
];

const CAT_LABEL = { artist: 'SANATÇI', period: 'DÖNEM', region: 'BÖLGE', name: 'ESER ADI', century: 'YÜZYIL' };

/* ══════════════════════════════════════════════════════════════════
   YARDIMCI FONKSİYONLAR
══════════════════════════════════════════════════════════════════ */

/** Fisher-Yates ile dizi karıştırma — orijinali değiştirmez */
function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const $ = id => document.getElementById(id);

let _toastTimer = null;
function toast(msg, ms = 2600) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.remove('hidden', 'toast-show');
  void el.offsetWidth;
  el.classList.add('toast-show');
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => el.classList.remove('toast-show'), ms);
}

/* ══════════════════════════════════════════════════════════════════
   EKRAN YÖNETİCİSİ
══════════════════════════════════════════════════════════════════ */
const SCREENS = ['loading', 'intro', 'quiz', 'results', 'board'];

function show(name) {
  SCREENS.forEach(id => {
    const el = $('screen-' + id);
    if (el) el.classList.toggle('active', id === name);
  });
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ══════════════════════════════════════════════════════════════════
   GÖRSEL YÜKLEME
   Her zaman 'ok' ya da 'error' ile sonuçlanan Promise döner.
══════════════════════════════════════════════════════════════════ */
function loadImg(imgEl, src, alt) {
  return new Promise(resolve => {
    if (!src) { resolve('error'); return; }
    imgEl.alt = alt || '';
    const done = s => { imgEl.onload = imgEl.onerror = null; resolve(s); };
    imgEl.onload  = () => done('ok');
    imgEl.onerror = () => done('error');
    imgEl.src = src;
    if (imgEl.complete && imgEl.naturalWidth > 0) done('ok');
  });
}

/* ══════════════════════════════════════════════════════════════════
   VERİ — ESERLER
══════════════════════════════════════════════════════════════════ */
async function fetchArtworks() {
  const res = await fetch(CFG.dataURL);
  if (!res.ok) throw new Error(`Veri yüklenemedi: ${CFG.dataURL} (${res.status})`);
  return res.json();
}

/* ══════════════════════════════════════════════════════════════════
   SORU OLUŞTURMA
   Bir eser için 5 soru tipi oluşturur; rastgele 1 tanesi seçilir.
══════════════════════════════════════════════════════════════════ */
function buildAllQuestionsForArtwork(artwork) {
  const allArtworks = S.artworks;

  // Q1–Q3: JSON'daki seçeneklerden
  const base = Q_DEFS.map(def => {
    const opt = artwork.options[def.key];
    return {
      key:     def.key,
      label:   def.label,
      icon:    def.icon,
      correct: opt.correct,
      options: shuffle([opt.correct, ...opt.wrong]),
    };
  });

  // Q4: Eserin adı — diğer eserler yanlış şık olarak kullanılır
  const wrongNames = shuffle(
    allArtworks.filter(a => a.id !== artwork.id).map(a => a.title)
  ).slice(0, 3);
  const q4 = {
    key:     'name',
    label:   'Bu tablonun adı nedir?',
    icon:    '🖼️',
    correct: artwork.title,
    options: shuffle([artwork.title, ...wrongNames]),
  };

  // Q5: Yüzyıl — year alanından hesaplanır
  const yearNum = parseInt((artwork.year || '1900').replace(/[^0-9]/g, '').slice(0, 4)) || 1900;
  const century = Math.ceil(yearNum / 100);
  const correctCentury = `${century}. Yüzyıl`;
  const wrongCenturies = shuffle(
    [-2, -1, 1, 2].map(d => century + d).filter(c => c >= 12 && c <= 21)
  ).slice(0, 3).map(c => `${c}. Yüzyıl`);
  const q5 = {
    key:     'century',
    label:   'Bu eser hangi yüzyılda tamamlanmıştır?',
    icon:    '📅',
    correct: correctCentury,
    options: shuffle([correctCentury, ...wrongCenturies]),
  };

  return [...base, q4, q5];
}

/* ══════════════════════════════════════════════════════════════════
   TUR OLUŞTURMA — FİSHER-YATES + rastgele soru seçimi
══════════════════════════════════════════════════════════════════ */
function buildRounds() {
  const N = Math.min(CFG.maxRounds, S.artworks.length);
  const selected = shuffle(S.artworks).slice(0, N);

  return selected.map(artwork => {
    const allQ   = buildAllQuestionsForArtwork(artwork);
    const question = allQ[Math.floor(Math.random() * allQ.length)];
    return { artwork, question };
  });
}

/* ══════════════════════════════════════════════════════════════════
   LİDERLİK TABLOSU
══════════════════════════════════════════════════════════════════ */
const Board = {
  _load() { try { return JSON.parse(localStorage.getItem(CFG.boardKey)) || []; } catch { return []; } },
  _save(d) { try { localStorage.setItem(CFG.boardKey, JSON.stringify(d)); } catch {} },
  add(name, score, total) {
    const data  = this._load();
    const entry = { name: (name || 'Anonim').trim().slice(0, 20), score, total, ts: Date.now() };
    data.push(entry);
    data.sort((a, b) => {
      const pa = a.score / a.total;
      const pb = b.score / b.total;
      return pb !== pa ? pb - pa : a.ts - b.ts;
    });
    if (data.length > CFG.maxBoard) data.length = CFG.maxBoard;
    this._save(data);
    return data.findIndex(e => e.ts === entry.ts) + 1;
  },
  all() { return this._load(); },
};

/* ══════════════════════════════════════════════════════════════════
   GİRİŞ EKRANI — rastgele bir eser önizlemesi göster
══════════════════════════════════════════════════════════════════ */
async function renderIntro() {
  // Önizleme için rastgele bir eser seç
  const preview = S.artworks[Math.floor(Math.random() * S.artworks.length)];

  $('preview-spinner').classList.remove('hidden');
  $('preview-error').classList.add('hidden');
  const imgEl = $('preview-img');
  imgEl.style.display = '';

  const status = await loadImg(imgEl, preview.image, preview.title);
  $('preview-spinner').classList.add('hidden');

  if (status === 'error') {
    $('preview-error-title').textContent = preview.title;
    $('preview-error').classList.remove('hidden');
    imgEl.style.display = 'none';
  }

  $('btn-start-text').textContent = 'Oyunu Başlat';
  $('played-notice').classList.add('hidden'); // Sonsuz modda "bugün oynadın" yok

  show('intro');
}

/* ══════════════════════════════════════════════════════════════════
   TEST BAŞLAT
══════════════════════════════════════════════════════════════════ */
function startQuiz() {
  // Durumu sıfırla
  S.ri          = 0;
  S.score        = 0;
  S.answers      = [];
  S.savedToBoard = false;

  // Fisher-Yates ile N tur oluştur
  S.rounds = buildRounds();

  show('quiz');
  renderRound();
}

/* ══════════════════════════════════════════════════════════════════
   TUR GÖSTER — görsel yükleme + soru gösterimi birleşik
══════════════════════════════════════════════════════════════════ */
async function renderRound() {
  const total   = S.rounds.length;
  const ri      = S.ri;
  const round   = S.rounds[ri];
  const artwork = round.artwork;
  const q       = round.question;

  // İlerleme çubuğu
  $('progress-fill').style.width  = `${(ri / total) * 100}%`;
  $('progress-label').textContent = `Soru ${ri + 1} / ${total}`;
  $('score-badge').textContent    = `${S.score}/${total}`;

  // Resmi yükle — sanat şeridi güncellenir
  const artImgEl = $('quiz-art');
  artImgEl.src = '';   // eski resmi temizle
  const artLabel = $('quiz-art-label');
  artLabel.textContent = '⏳ Yükleniyor…';

  // Soruyu HEMEN göster (yükleme beklenilmez — daha iyi UX)
  $('q-category').textContent = `${q.icon} ${CAT_LABEL[q.key] || q.key.toUpperCase()}`;
  $('q-text').textContent     = q.label;

  // Seçenekler
  const optWrap = $('q-options');
  optWrap.innerHTML = '';
  const LETTERS = ['A', 'B', 'C', 'D'];
  q.options.forEach((opt, i) => {
    const btn = document.createElement('button');
    btn.className     = 'opt-btn';
    btn.dataset.value = opt;
    btn.innerHTML = `
      <span class="opt-letter">${LETTERS[i]}</span>
      <span class="opt-text">${opt}</span>
      <span class="opt-icon"></span>
    `;
    btn.addEventListener('click', () => handleAnswer(opt, q, round));
    optWrap.appendChild(btn);
  });

  // Açıklama kutusunu yeni tur için gizle
  $('answer-explanation').classList.add('hidden');

  // Sonraki / Bitir butonu
  $('btn-next').classList.add('hidden');
  $('btn-next-label').textContent = ri === total - 1 ? 'Sonuçları Gör' : 'Sonraki Soru';

  // Resmi arka planda yükle
  loadImg(artImgEl, artwork.image, artwork.title).then(status => {
    artLabel.textContent = status === 'ok' ? `🖼️ ${artwork.title}` : '⚠️ Görsel yüklenemedi';
  });
}

/* ══════════════════════════════════════════════════════════════════
   CEVAP AÇIKLAMASI — soru tipine göre akıllı metin üretir
══════════════════════════════════════════════════════════════════ */
function buildExplanation(question, artwork) {
  const desc = artwork.description || '';
  switch (question.key) {
    case 'artist':
      return `Bu eser, <strong>${artwork.artist}</strong> tarafından <strong>${artwork.year || 'bilinmeyen bir tarihte'}</strong> yapılmıştır.<br><br>${desc}`;
    case 'period':
      return `Bu eser, <strong>${artwork.period}</strong> dönemine aitti; bu dönem sanat tarihindeki önemli akımlardan biridir.<br><br>${desc}`;
    case 'region':
      return `Bu eser <strong>${artwork.region}</strong>'da yaratılmıştır. Bölgenin sanat geleneği bu eserde belirgin biçimde görülmektedir.<br><br>${desc}`;
    case 'name':
      return `Bu tablonun adı <strong>“${artwork.title}”</strong>'dir. ${artwork.artist} tarafından ${artwork.period} döneminde yapılmıştır.<br><br>${desc}`;
    case 'century': {
      const yearNum = parseInt((artwork.year || '1900').replace(/[^0-9]/g, '').slice(0, 4)) || 1900;
      const century = Math.ceil(yearNum / 100);
      return `Bu eser <strong>${artwork.year || ''}</strong> yılında tamamlanmış olup <strong>${century}. Yüzyıl</strong>'a aittir.<br><br>${desc}`;
    }
    default:
      return desc;
  }
}

/* ══════════════════════════════════════════════════════════════════
   CEVAP İŞLE
══════════════════════════════════════════════════════════════════ */
function handleAnswer(chosen, q, round) {
  const ok = chosen === q.correct;
  if (ok) S.score++;

  S.answers.push({ artwork: round.artwork, question: q, chosen, ok });

  // Seçenekleri kilitle ve renklendir
  $('q-options').querySelectorAll('.opt-btn').forEach(btn => {
    btn.disabled = true;
    const val  = btn.dataset.value;
    const icon = btn.querySelector('.opt-icon');
    if (val === q.correct)          { btn.classList.add('state-correct'); icon.textContent = '✓'; }
    else if (val === chosen && !ok) { btn.classList.add('state-wrong');   icon.textContent = '✗'; }
  });

  $('score-badge').textContent = `${S.score}/${S.rounds.length}`;

  // Inline açıklama kutusunu göster
  const expl = $('answer-explanation');
  expl.innerHTML = `
    <div class="expl-label"><span>💡</span> Neden bu cevap doğru?</div>
    <div class="expl-text">${buildExplanation(q, round.artwork)}</div>
  `;
  // Animasyonu yeniden tetikle
  expl.classList.remove('hidden');
  void expl.offsetWidth;

  $('btn-next').classList.remove('hidden');
}

/* ══════════════════════════════════════════════════════════════════
   OYUNU BİTİR
══════════════════════════════════════════════════════════════════ */
async function finishQuiz() {
  $('progress-fill').style.width = '100%';
  await renderResults();
  show('results');
  setTimeout(() => animateRing(S.score, S.rounds.length), 120);
}

/* ══════════════════════════════════════════════════════════════════
   SONUÇLAR EKRANI
══════════════════════════════════════════════════════════════════ */
async function renderResults() {
  const total = S.rounds.length;
  const score = S.score;
  const pct   = score / total;

  // Skor halkası
  $('ring-num').textContent = score;
  const ringDen = document.querySelector('.ring-den');
  if (ringDen) ringDen.textContent = `/${total}`;

  // Başlık
  const headline =
    pct === 1    ? 'Sanat Ustası! 🏆' :
    pct >= 0.8   ? 'Mükemmel! 🎊' :
    pct >= 0.6   ? 'Çok İyi! 🌟' :
    pct >= 0.4   ? 'İyi Deneme! 👍' :
    'Biraz Daha Çalışın 📚';
  $('result-headline').textContent = headline;

  // Reveal bölümünü gizle (tek eser değil, oturum var)
  const revealSec = document.querySelector('.reveal-section');
  if (revealSec) revealSec.style.display = 'none';

  // Cevap incelemesi — tüm N tur
  const list = $('review-list');
  list.innerHTML = '';

  S.answers.forEach(ans => {
    const li       = document.createElement('li');
    li.className   = `review-item ${ans.ok ? 'ok' : 'bad'}`;
    const wrongHint = !ans.ok
      ? `<div class="review-correct">✓ ${ans.question.correct}</div>` : '';
    li.innerHTML = `
      <span class="review-icon">${ans.ok ? '✅' : '❌'}</span>
      <div class="review-body">
        <div class="review-q">${ans.question.icon} ${ans.artwork.title}</div>
        <div class="review-chosen">${ans.chosen}</div>
        ${wrongHint}
      </div>
    `;
    list.appendChild(li);
  });

  // Kaydet formunu sıfırla
  $('nickname-input').value = '';
  $('nickname-input').style.borderColor = '';
  $('save-msg').classList.add('hidden');
  $('btn-save').disabled   = false;
  $('btn-save').textContent = 'Kaydet';
}

/* ══════════════════════════════════════════════════════════════════
   SKOR HALKASI ANİMASYONU
══════════════════════════════════════════════════════════════════ */
function animateRing(score, total) {
  const circle = $('ring-progress');
  const r      = 42;
  const circ   = +(2 * Math.PI * r).toFixed(2);
  const frac   = total > 0 ? score / total : 0;

  circle.style.strokeDasharray  = `${circ}`;
  circle.style.strokeDashoffset = `${circ * (1 - frac)}`;

  const c = frac < 0.4 ? '#f87171' : frac < 0.7 ? '#f59e0b' : frac < 1 ? '#c9a96e' : '#34d399';
  circle.style.stroke = c;
}

/* ══════════════════════════════════════════════════════════════════
   LİDERLİK TABLOSU EKRANI
══════════════════════════════════════════════════════════════════ */
function renderBoard() {
  const entries = Board.all();
  const list    = $('board-list');
  const empty   = $('board-empty');
  const medals  = ['🥇', '🥈', '🥉'];

  $('board-date').textContent = 'Tüm Zamanların En İyileri';
  list.innerHTML = '';

  if (entries.length === 0) {
    empty.classList.remove('hidden');
    return;
  }
  empty.classList.add('hidden');

  entries.forEach((e, i) => {
    const pct = Math.round((e.score / e.total) * 100);
    const row = document.createElement('div');
    row.className = 'board-row';
    row.style.animationDelay = `${i * 0.045}s`;
    row.innerHTML = `
      <span class="board-rank">${i < 3 ? medals[i] : i + 1}</span>
      <span class="board-name">${escHtml(e.name)}</span>
      <span class="board-score">${e.score}/${e.total} · %${pct}</span>
      <span class="board-time">${new Date(e.ts).toLocaleDateString('tr-TR', { day:'numeric', month:'short' })}</span>
    `;
    list.appendChild(row);
  });
}

function escHtml(str) {
  const d = document.createElement('div');
  d.appendChild(document.createTextNode(str));
  return d.innerHTML;
}

/* ══════════════════════════════════════════════════════════════════
   OLAY DİNLEYİCİLERİ — yalnızca bir kez bağlanır
══════════════════════════════════════════════════════════════════ */
function bindEvents() {

  // ── Giriş Ekranı ──────────────────────────────────────────────
  $('btn-start').addEventListener('click', startQuiz);

  $('btn-board-intro').addEventListener('click', () => {
    renderBoard();
    show('board');
  });

  // ── Quiz Ekranı ────────────────────────────────────────────────
  $('btn-quiz-back').addEventListener('click', () => show('intro'));

  $('btn-next').addEventListener('click', () => {
    S.ri++;
    if (S.ri < S.rounds.length) {
      renderRound();
    } else {
      finishQuiz();
    }
  });

  // ── Sonuçlar Ekranı ────────────────────────────────────────────
  $('btn-play-again').addEventListener('click', startQuiz);

  $('btn-board-results').addEventListener('click', () => {
    renderBoard();
    show('board');
  });

  $('btn-save').addEventListener('click', () => {
    const name = $('nickname-input').value.trim();
    if (!name) {
      $('nickname-input').focus();
      $('nickname-input').style.borderColor = 'var(--red)';
      setTimeout(() => { $('nickname-input').style.borderColor = ''; }, 1500);
      toast('⚠️ Lütfen önce bir takma ad girin!');
      return;
    }
    const rank = Board.add(name, S.score, S.rounds.length);
    S.savedToBoard = true;
    const msg = $('save-msg');
    msg.textContent = `✅ Kaydedildi! ${S.rounds.length} soruluk turda #${rank}. sıradasınız.`;
    msg.classList.remove('hidden');
    $('btn-save').disabled    = true;
    $('btn-save').textContent = 'Kaydedildi ✓';
    toast(`🏆 #${rank}. sıradasınız!`);
  });

  $('btn-share').addEventListener('click', async () => {
    const total = S.rounds.length;
    const text  = `Sonsuz Sanat Bilgi Yarışması 🎨\nPuanım: ${S.score}/${total} (${Math.round(S.score/total*100)}%)\nBeni geçebilir misin?`;
    if (navigator.share) {
      try { await navigator.share({ title: 'Sonsuz Sanat Bilgi Yarışması', text }); } catch {}
    } else {
      try { await navigator.clipboard.writeText(text); toast('📋 Panoya kopyalandı!'); }
      catch { toast('Puan: ' + text); }
    }
  });

  // ── Liderlik Tablosu ───────────────────────────────────────────
  $('btn-board-back').addEventListener('click',  () => show('intro'));
  $('btn-board-back2').addEventListener('click', () => show('intro'));
}

/* ══════════════════════════════════════════════════════════════════
   BAŞLATMA
══════════════════════════════════════════════════════════════════ */
async function init() {
  show('loading');
  try {
    S.artworks = await fetchArtworks();

    if (!S.artworks || S.artworks.length === 0) {
      throw new Error('Eser verisi boş!');
    }

    bindEvents();
    await renderIntro();

  } catch (err) {
    console.error('[Sanat Sınavı] Başlatma hatası:', err);
    const sc = $('screen-loading');
    sc.style.cssText = 'display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1rem;padding:2rem;text-align:center;';
    sc.innerHTML = `
      <div style="font-size:2.5rem">⚠️</div>
      <h2 style="font-family:var(--ff-display);color:var(--txt)">Yükleme Başarısız</h2>
      <p style="color:var(--txt2);font-size:.9rem">${err.message}</p>
      <p style="color:var(--txt3);font-size:.8rem">Yerel sunucudan çalıştırın:<br>
        <code style="color:var(--gold)">node server.js . 3721</code>
      </p>
      <button onclick="location.reload()" class="btn btn-gold" style="margin-top:.5rem">🔄 Yeniden Dene</button>
    `;
  }
}

document.addEventListener('DOMContentLoaded', init);
