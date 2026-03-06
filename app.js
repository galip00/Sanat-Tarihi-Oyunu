/**
 * app.js — Daily Art Challenge Core Logic
 *
 * Flow:
 *  Loading → Intro → Quiz (3 questions) → Results → Leaderboard
 */

'use strict';

/* ═══════════════════════════════════════════════════════════════
   STATE
═══════════════════════════════════════════════════════════════ */
const State = {
  artworks: [],       // all loaded artworks
  artwork: null,      // today's artwork
  today: '',          // "YYYY-MM-DD"

  questions: [],      // [{key, label, correct, options:[]}]
  currentQ: 0,        // index 0-2
  score: 0,
  answers: [],        // [{key, label, userAnswer, correct, isCorrect}]
  alreadyPlayed: false,
  previousResult: null, // saved result object for repeat viewing
  savedToLeaderboard: false, // whether this session score was saved
};

/* ═══════════════════════════════════════════════════════════════
   CONSTANTS
═══════════════════════════════════════════════════════════════ */
const STORAGE_KEY_RESULT = 'dac_result'; // persists today's quiz result
const LABELS = ['A', 'B', 'C', 'D'];
const QUESTION_DEFS = [
  { key: 'artist', label: 'Who painted this artwork?' },
  { key: 'period', label: 'Which art period does it belong to?' },
  { key: 'region', label: 'Which region or country is it associated with?' },
];

/* ═══════════════════════════════════════════════════════════════
   ELEMENT REFS
═══════════════════════════════════════════════════════════════ */
const $ = id => document.getElementById(id);
const screens = {
  loading:     $('loading-screen'),
  intro:       $('intro-screen'),
  quiz:        $('quiz-screen'),
  results:     $('results-screen'),
  leaderboard: $('leaderboard-screen'),
};

/* ═══════════════════════════════════════════════════════════════
   SCREEN NAVIGATION
═══════════════════════════════════════════════════════════════ */
function showScreen(name) {
  Object.values(screens).forEach(s => s.classList.remove('active'));
  screens[name].classList.add('active');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ═══════════════════════════════════════════════════════════════
   DATE UTILS
═══════════════════════════════════════════════════════════════ */
function getToday() {
  const d = new Date();
  return d.toISOString().split('T')[0]; // "YYYY-MM-DD"
}

function pickArtworkForDate(artworks, dateStr) {
  // Deterministic: pick artwork by day-of-year % count
  const start = new Date(dateStr);
  const dayOfYear = Math.floor(
    (start - new Date(start.getFullYear(), 0, 0)) / 86400000
  );
  // First try to find one explicitly set for today
  const exact = artworks.find(a => a.date === dateStr);
  if (exact) return exact;
  // Otherwise rotate
  return artworks[dayOfYear % artworks.length];
}

/* ═══════════════════════════════════════════════════════════════
   DATA LOADING
═══════════════════════════════════════════════════════════════ */
async function loadArtworks() {
  const resp = await fetch('artworks.json');
  if (!resp.ok) throw new Error('Failed to load artworks.json');
  return resp.json();
}

/* ═══════════════════════════════════════════════════════════════
   IMAGE HELPER  — handles broken / blocked image URLs gracefully
═══════════════════════════════════════════════════════════════ */
function setImage(imgEl, src, altText = 'Artwork') {
  imgEl.alt = altText;

  // Placeholder shown when the URL fails
  imgEl.onerror = () => {
    imgEl.onerror = null; // prevent infinite loop
    imgEl.src = '';
    imgEl.style.display = 'none';

    // Insert a styled placeholder sibling
    const existing = imgEl.parentElement.querySelector('.img-placeholder');
    if (!existing) {
      const ph = document.createElement('div');
      ph.className = 'img-placeholder';
      ph.innerHTML = `
        <div class="ph-inner">
          <div class="ph-icon">🖼️</div>
          <p class="ph-title">${altText}</p>
          <p class="ph-hint">Image could not be loaded.<br>Check your internet connection.</p>
        </div>
      `;
      imgEl.parentElement.insertBefore(ph, imgEl.nextSibling);
    }
  };

  imgEl.src = src;
}

/* ═══════════════════════════════════════════════════════════════
   QUESTION BUILDER
═══════════════════════════════════════════════════════════════ */
function buildQuestions(artwork) {
  return QUESTION_DEFS.map(def => {
    const q = artwork.questions[def.key];
    const options = shuffle([q.correct, ...q.incorrect]);
    return {
      key: def.key,
      label: def.label,
      correct: q.correct,
      options,
    };
  });
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/* ═══════════════════════════════════════════════════════════════
   PERSISTENCE
═══════════════════════════════════════════════════════════════ */
function saveResult(result) {
  localStorage.setItem(STORAGE_KEY_RESULT, JSON.stringify(result));
}

function loadSavedResult() {
  try {
    const r = JSON.parse(localStorage.getItem(STORAGE_KEY_RESULT));
    if (r && r.date === getToday()) return r;
  } catch { /* ignore */ }
  return null;
}

/* ═══════════════════════════════════════════════════════════════
   INTRO SCREEN
═══════════════════════════════════════════════════════════════ */
function renderIntro() {
  // Blurred preview image
  const img = $('artwork-image');
  img.classList.remove('revealed');
  // Remove any stale placeholder
  const oldPh = img.parentElement.querySelector('.img-placeholder');
  if (oldPh) { oldPh.remove(); img.style.display = ''; }
  setImage(img, State.artwork.image, State.artwork.title);

  // Always keep start button enabled so user can replay
  const startBtn = $('start-btn');
  startBtn.disabled = false;
  startBtn.style.opacity = '';

  if (State.alreadyPlayed) {
    $('already-played-banner').classList.remove('hidden');
    startBtn.innerHTML = `
      <span>Play Again 🔄</span>
      <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
    `;
  } else {
    $('already-played-banner').classList.add('hidden');
    startBtn.innerHTML = `
      <span>Start Today's Challenge</span>
      <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>
    `;
  }
}

/* ═══════════════════════════════════════════════════════════════
   QUIZ SCREEN
═══════════════════════════════════════════════════════════════ */
function startQuiz() {
  State.currentQ = 0;
  State.score = 0;
  State.answers = [];
  State.questions = buildQuestions(State.artwork);

  // Thumb image
  setImage($('quiz-artwork-thumb'), State.artwork.image, State.artwork.title);

  showScreen('quiz');
  renderQuestion();
}

function renderQuestion() {
  const q = State.questions[State.currentQ];
  const total = State.questions.length;

  // Progress
  $('progress-fill').style.width = `${((State.currentQ) / total) * 100}%`;
  $('progress-label').textContent = `Question ${State.currentQ + 1} of ${total}`;
  $('score-pill').textContent = `${State.score} / ${total}`;

  // Question text
  $('question-category').textContent = getCategoryLabel(q.key);
  $('question-text').textContent = q.label;

  // Options
  const grid = $('options-grid');
  grid.innerHTML = '';
  q.options.forEach((opt, idx) => {
    const btn = document.createElement('button');
    btn.className = 'option-btn';
    btn.id = `option-${idx}`;
    btn.setAttribute('data-value', opt);
    btn.innerHTML = `
      <span class="option-label">${LABELS[idx]}</span>
      <span class="option-text">${opt}</span>
      <span class="option-icon"></span>
    `;
    btn.addEventListener('click', () => handleAnswer(opt, q));
    grid.appendChild(btn);
  });

  // Hide next button
  $('next-btn').classList.add('hidden');
  const isLast = State.currentQ === total - 1;
  $('next-btn-label').textContent = isLast ? 'See Results' : 'Next Question';
}

function getCategoryLabel(key) {
  const map = { artist: '🎨 Artist', period: '🏛️ Art Period', region: '🌍 Region' };
  return map[key] || key;
}

function handleAnswer(selected, question) {
  const isCorrect = selected === question.correct;
  if (isCorrect) State.score++;

  // Record answer
  State.answers.push({
    key: question.key,
    label: question.label,
    userAnswer: selected,
    correct: question.correct,
    isCorrect,
  });

  // Highlight all options
  document.querySelectorAll('.option-btn').forEach(btn => {
    btn.disabled = true;
    const val = btn.getAttribute('data-value');
    const icon = btn.querySelector('.option-icon');
    if (val === question.correct) {
      btn.classList.add('correct');
      icon.textContent = '✓';
    } else if (val === selected && !isCorrect) {
      btn.classList.add('incorrect');
      icon.textContent = '✗';
    }
  });

  // Update score pill
  $('score-pill').textContent = `${State.score} / ${State.questions.length}`;

  // Show next/results button
  $('next-btn').classList.remove('hidden');
}

$('next-btn').addEventListener('click', () => {
  State.currentQ++;
  if (State.currentQ < State.questions.length) {
    renderQuestion();
  } else {
    // Quiz complete
    $('progress-fill').style.width = '100%';
    finishQuiz();
  }
});

/* ═══════════════════════════════════════════════════════════════
   FINISH & RESULTS
═══════════════════════════════════════════════════════════════ */
function finishQuiz() {
  const result = {
    date: State.today,
    score: State.score,
    artworkId: State.artwork.id,
    answers: State.answers,
  };
  saveResult(result);
  State.alreadyPlayed = true;
  State.previousResult = result;
  renderResults(result);
  showScreen('results');

  // Animate ring
  requestAnimationFrame(() => animateScoreRing(State.score));
}

function renderResults(result) {
  const art = State.artwork;
  const score = result.score;

  // Score ring
  $('final-score-num').textContent = score;
  const headlines = ['Keep Studying! 📚', 'Good Effort! 🌟', 'Almost Perfect! 🎉', 'Art Master! 🏆'];
  const emojis = ['😅', '😊', '🎊', '🥇'];
  $('result-headline').textContent = headlines[score];
  $('result-emoji').textContent = emojis[score];

  // Artwork info — remove stale placeholder first
  const oldPh2 = $('results-image').parentElement.querySelector('.img-placeholder');
  if (oldPh2) { oldPh2.remove(); $('results-image').style.display = ''; }
  $('results-image').classList.add('revealed');
  setImage($('results-image'), art.image, art.title);
  $('results-title').textContent = art.title;
  $('results-artist').textContent = art.artist;
  $('results-period').textContent = art.period;
  $('results-region').textContent = art.region;
  $('results-year').textContent = art.year;
  $('results-description').textContent = art.description;

  // Answer review
  const list = $('answer-review-list');
  list.innerHTML = '';
  result.answers.forEach(ans => {
    const div = document.createElement('div');
    div.className = `review-item ${ans.isCorrect ? 'review-correct' : 'review-incorrect'}`;
    div.innerHTML = `
      <span class="review-icon">${ans.isCorrect ? '✅' : '❌'}</span>
      <div class="review-content">
        <div class="review-q">${getCategoryLabel(ans.key)}</div>
        <div class="review-your">${ans.userAnswer}</div>
        ${!ans.isCorrect ? `<div class="review-correct-ans">Correct: ${ans.correct}</div>` : ''}
      </div>
    `;
    list.appendChild(div);
  });

  // Reset leaderboard input
  $('nickname-input').value = '';
  $('save-feedback').classList.add('hidden');
  $('save-score-btn').disabled = false;
  $('save-score-btn').textContent = 'Save Score';
}

function animateScoreRing(score) {
  const circle = $('ring-progress-circle');
  const circumference = 326.7;
  const fraction = score / 3;
  const offset = circumference * (1 - fraction);
  circle.style.strokeDashoffset = circumference; // reset
  // Animate after a frame
  setTimeout(() => {
    circle.style.strokeDashoffset = offset;
    // Color by score
    if (score === 3) circle.style.stroke = '#34d399';
    else if (score === 2) circle.style.stroke = '#c9a96e';
    else if (score === 1) circle.style.stroke = '#f59e0b';
    else circle.style.stroke = '#f87171';
  }, 50);
}

/* ═══════════════════════════════════════════════════════════════
   LEADERBOARD
═══════════════════════════════════════════════════════════════ */
function renderLeaderboard() {
  const entries = Leaderboard.getEntries(State.today);
  const list = $('leaderboard-list');
  const empty = $('leaderboard-empty');
  const medals = ['🥇', '🥈', '🥉'];

  // Date subtitle
  const pretty = new Date(State.today + 'T00:00:00').toLocaleDateString(undefined, {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
  });
  $('leaderboard-date-subtitle').textContent = pretty;

  list.innerHTML = '';

  // ── Show prompt if user played but hasn't saved yet ──────────
  const unsavedBanner = $('lb-unsaved-banner');
  if (State.alreadyPlayed && !State.savedToLeaderboard && unsavedBanner) {
    unsavedBanner.classList.remove('hidden');
  } else if (unsavedBanner) {
    unsavedBanner.classList.add('hidden');
  }

  if (entries.length === 0) {
    empty.classList.remove('hidden');
    return;
  }
  empty.classList.add('hidden');

  entries.forEach((entry, idx) => {
    const row = document.createElement('div');
    row.className = 'leaderboard-row';
    row.style.animationDelay = `${idx * 0.06}s`;
    row.innerHTML = `
      <span class="lb-rank">${idx < 3 ? medals[idx] : idx + 1}</span>
      <span class="lb-name">${escapeHtml(entry.nickname)}</span>
      <span class="lb-score">${entry.score}/3</span>
      <span class="lb-time">${Leaderboard.formatTime(entry.timestamp)}</span>
    `;
    list.appendChild(row);
  });
}

/* ═══════════════════════════════════════════════════════════════
   UTILITIES
═══════════════════════════════════════════════════════════════ */
function escapeHtml(str) {
  const d = document.createElement('div');
  d.appendChild(document.createTextNode(str));
  return d.innerHTML;
}

function showToast(msg, duration = 2800) {
  const toast = $('toast');
  toast.textContent = msg;
  toast.classList.remove('hidden');
  requestAnimationFrame(() => {
    toast.classList.add('show');
    setTimeout(() => {
      toast.classList.remove('show');
      setTimeout(() => toast.classList.add('hidden'), 350);
    }, duration);
  });
}

/* ═══════════════════════════════════════════════════════════════
   EVENT LISTENERS
═══════════════════════════════════════════════════════════════ */

// Intro — Start / Play Again
$('start-btn').addEventListener('click', () => {
  // Reset saved flag so user can save a fresh score after replaying
  State.savedToLeaderboard = false;
  startQuiz();
});

$('leaderboard-intro-btn').addEventListener('click', () => {
  renderLeaderboard();
  showScreen('leaderboard');
});

$('view-results-again-btn').addEventListener('click', () => {
  if (State.previousResult) {
    renderResults(State.previousResult);
    showScreen('results');
    requestAnimationFrame(() => animateScoreRing(State.previousResult.score));
  }
});

// Quiz back
$('back-to-intro').addEventListener('click', () => showScreen('intro'));

// Results
$('save-score-btn').addEventListener('click', () => {
  const nickname = $('nickname-input').value.trim();
  if (!nickname) {
    $('nickname-input').focus();
    $('nickname-input').style.borderColor = 'var(--incorrect)';
    setTimeout(() => ($('nickname-input').style.borderColor = ''), 1500);
    showToast('⚠️ Please enter a nickname first!');
    return;
  }
  const { rank } = Leaderboard.addEntry(State.today, nickname, State.score);
  State.savedToLeaderboard = true;
  const fb = $('save-feedback');
  fb.textContent = `✅ Saved! You're ranked #${rank} today.`;
  fb.classList.remove('hidden');
  $('save-score-btn').disabled = true;
  $('save-score-btn').textContent = 'Saved ✓';
  showToast(`You're ranked #${rank} on today's leaderboard! 🏆`);
});

$('view-leaderboard-btn').addEventListener('click', () => {
  renderLeaderboard();
  showScreen('leaderboard');
});

$('share-btn').addEventListener('click', async () => {
  const score = State.previousResult ? State.previousResult.score : State.score;
  const text = `I scored ${score}/3 on today's Daily Art Challenge! 🎨 Can you beat me?`;
  if (navigator.share) {
    try { await navigator.share({ title: 'Daily Art Challenge', text }); } catch { /* cancelled */ }
  } else {
    await navigator.clipboard.writeText(text);
    showToast('Result copied to clipboard!');
  }
});

// Leaderboard — unsaved banner → go save
document.addEventListener('click', e => {
  if (e.target.id === 'lb-go-save-btn') {
    if (State.previousResult) {
      renderResults(State.previousResult);
      showScreen('results');
      requestAnimationFrame(() => animateScoreRing(State.previousResult.score));
    } else {
      showScreen('intro');
    }
  }
});

// Leaderboard back
$('back-from-leaderboard').addEventListener('click', () => showScreen('intro'));
$('back-from-leaderboard-btn').addEventListener('click', () => showScreen('intro'));

/* ═══════════════════════════════════════════════════════════════
   INIT
═══════════════════════════════════════════════════════════════ */
async function init() {
  showScreen('loading');

  try {
    State.artworks = await loadArtworks();
    State.today = getToday();
    State.artwork = pickArtworkForDate(State.artworks, State.today);
    State.questions = buildQuestions(State.artwork);

    // Check if already played today
    const saved = loadSavedResult();
    if (saved) {
      State.alreadyPlayed = true;
      State.previousResult = saved;
      // Restore score & answers from saved result
      State.score = saved.score;
      State.answers = saved.answers;
    }

    renderIntro();
    showScreen('intro');
  } catch (err) {
    console.error(err);
    screens.loading.innerHTML = `
      <div style="text-align:center;padding:2rem;color:var(--text-secondary)">
        <div style="font-size:2.5rem;margin-bottom:1rem">⚠️</div>
        <p>Failed to load artwork data.</p>
        <p style="font-size:0.85rem;margin-top:0.5rem;opacity:0.6">Make sure you're serving via a local server, not opening as a file.</p>
        <button onclick="init()" style="margin-top:1.5rem" class="btn btn-primary">Retry</button>
      </div>
    `;
  }
}

// Expose init for retry button
window.init = init;

document.addEventListener('DOMContentLoaded', init);
