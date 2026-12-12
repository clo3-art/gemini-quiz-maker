const form = document.getElementById('quiz-form');
const imageInput = document.getElementById('image');
const drop = document.getElementById('drop');
const dropText = document.getElementById('drop-text');
const preview = document.getElementById('preview');
const clearBtn = document.getElementById('clear-image');
const submitBtn = document.getElementById('submit');
const errorEl = document.getElementById('error');
const resultEl = document.getElementById('result');
const scoreEl = document.getElementById('score');

let selectedFile = null;

function setFile(file) {
  selectedFile = file;
  if (file) {
    preview.src = URL.createObjectURL(file);
    preview.hidden = false;
    dropText.hidden = true;
    clearBtn.hidden = false;
  } else {
    preview.hidden = true;
    preview.removeAttribute('src');
    dropText.hidden = false;
    clearBtn.hidden = true;
    imageInput.value = '';
  }
}

imageInput.addEventListener('change', () => setFile(imageInput.files[0] || null));
clearBtn.addEventListener('click', () => setFile(null));

drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => {
  e.preventDefault();
  drop.classList.remove('over');
  const file = e.dataTransfer.files[0];
  if (file) setFile(file);
});

function showError(msg) {
  errorEl.textContent = msg;
  errorEl.hidden = !msg;
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (submitBtn.disabled) return;

  const text = form.text.value.trim();
  if (!selectedFile && !text) {
    showError('사진을 올리거나 텍스트를 입력하세요.');
    return;
  }

  const data = new FormData();
  if (selectedFile) data.append('image', selectedFile);
  data.append('text', text);
  data.append('count', form.count.value);
  data.append('level', form.level.value);
  data.append('type', form.type.value);

  showError('');
  submitBtn.disabled = true;
  submitBtn.textContent = '만드는 중… (10~30초 걸릴 수 있어요)';

  try {
    const res = await fetch('/api/quiz', { method: 'POST', body: data });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || '알 수 없는 오류가 생겼습니다.');
    renderQuiz(json);
  } catch (err) {
    showError(err.message);
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = '퀴즈 만들기';
  }
});

function renderQuiz({ title, summary = [], questions = [] }, { scroll = true } = {}) {
  document.getElementById('title').textContent = title || '퀴즈';

  const summaryEl = document.getElementById('summary');
  summaryEl.replaceChildren(...summary.map((line) => {
    const li = document.createElement('li');
    li.textContent = line;
    return li;
  }));

  const qWrap = document.getElementById('questions');
  qWrap.replaceChildren();
  scoreEl.hidden = true;

  let answered = 0;
  let correct = 0;

  questions.forEach((q, i) => {
    const box = document.createElement('div');
    box.className = 'q';

    const h = document.createElement('h3');
    h.textContent = `${i + 1}. ${q.question}`;
    box.append(h);

    if (q.audioText) box.append(renderListen(q));

    if (q.image) {
      const img = document.createElement('img');
      img.className = 'q-image';
      img.src = q.image;
      img.alt = q.imageAlt || '';
      box.append(img);
    }

    const finish = (isCorrect, note) => {
      if (isCorrect) correct++;
      const ex = document.createElement('p');
      ex.className = 'explain';
      ex.textContent = (isCorrect ? '정답! ' : '오답. ') + (note ? note + ' ' : '') + q.explanation;
      box.append(ex);

      answered++;
      if (answered === questions.length) {
        const sid = document.getElementById('student-id').value.trim();
        const sname = document.getElementById('student-name').value.trim();
        const who = [sid, sname].filter(Boolean).join(' ');
        scoreEl.textContent = `${who ? who + ' · ' : ''}점수: ${questions.length}문제 중 ${correct}문제 정답`;
        scoreEl.hidden = false;
      }
    };

    const isShort = q.kind === 'short' || !q.choices?.length;
    if (q.kind === 'verbTable') {
      box.append(renderVerbTable(q, finish));
    } else if (isShort) {
      box.append(renderShort(q, finish));
    } else {
      box.append(renderChoices(q, finish));
    }
    qWrap.append(box);
  });

  if (questions.length === 0) {
    const p = document.createElement('p');
    p.textContent = '문제를 만들 수 있는 학습 내용을 찾지 못했습니다.';
    qWrap.append(p);
  }

  resultEl.hidden = false;
  if (scroll) resultEl.scrollIntoView({ behavior: "smooth" });
}

function renderChoices(q, finish) {
  const choices = document.createElement('div');
  choices.className = 'choices';
  const buttons = q.choices.map((c, ci) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'choice';
    b.textContent = `${'①②③④⑤'[ci] || ci + 1 + ')'} ${c}`;
    b.addEventListener('click', () => {
      buttons.forEach((x) => { x.disabled = true; });
      buttons[q.answerIndex]?.classList.add('correct');
      if (ci !== q.answerIndex) b.classList.add('wrong');
      finish(ci === q.answerIndex);
    });
    return b;
  });
  choices.append(...buttons);
  return choices;
}

// 띄어쓰기, 문장부호, 대소문자 차이는 무시하고 비교한다.
function normalize(s) {
  return String(s || '').toLowerCase().replace(/[\s.,!?·'"()\[\]{}~\-_/]/g, '');
}

function renderShort(q, finish) {
  const row = document.createElement('div');
  row.className = 'short';

  const input = document.createElement('input');
  input.type = 'text';
  input.placeholder = '답을 입력하세요';
  input.autocomplete = 'off';

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'check';
  btn.textContent = '제출';

  const submit = () => {
    const given = normalize(input.value);
    if (!given) { input.focus(); return; }
    let ok;
    if (q.mustInclude) {
      // 답이 사람마다 다른 문제: 묶음마다 표현이 하나 이상 들어 있으면 정답으로 본다.
      ok = q.mustInclude.every((group) => group.some((w) => given.includes(normalize(w))));
    } else {
      const accepted = [q.answer, ...(q.acceptedAnswers || [])].map(normalize).filter(Boolean);
      ok = accepted.includes(given);
    }
    input.disabled = true;
    btn.disabled = true;
    input.classList.add(ok ? 'correct' : 'wrong');
    const note = q.mustInclude ? `예시 답안: ${q.answer}` : (ok ? '' : `모범 답안: ${q.answer}.`);
    finish(ok, note);
  };

  btn.addEventListener('click', submit);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); submit(); }
  });

  row.append(input, btn);
  return row;
}

// 선생님이 미리 만들어 둔 문제. Gemini를 부르지 않는다.
const TEACHER_QUIZ = {
  title: '일본어 문제',
  summary: [
    '시계를 보고 몇 시인지 일본어로 써 봅시다.',
    '일본어 질문에 일본어 문장으로 답해 봅시다.',
    '동사의 종류를 구분하여 설명하고 예를 들어 봅시다.',
    '그림이 의미하는 것을 일본어로 써 봅시다.',
    '일본어 단어를 듣고 히라가나로 써 봅시다.',
  ],
  questions: [
    {
      kind: 'short',
      question: '이 시계가 몇 시를 나타내는지 일본어로 써 보시오.',
      image: 'images/clock-4.svg',
      imageAlt: '4시를 가리키는 아날로그 시계',
      choices: [],
      answerIndex: -1,
      answer: 'よじ (4時)',
      acceptedAnswers: [
        'よじ', '4じ', '4時', '４時', '四時', 'ヨジ', 'yoji',
        'よじです', '4じです', '4時です', '四時です', 'よじ(4時)',
      ],
      explanation: '4時는 「よじ」라고 읽습니다. 「よんじ」가 아니니 주의하세요.',
    },
    {
      kind: 'short',
      question: '「何時に起きますか。」라는 질문에 자신의 답변을 일본어로 써 보세요.',
      choices: [],
      answerIndex: -1,
      answer: '「わたしは 7時(しちじ)に 起きます。」',
      acceptedAnswers: [],
      mustInclude: [
        ['時', 'じ', 'ジ'],
        ['起き', 'おき', 'オキ'],
      ],
      explanation: '「~時に 起きます」 형태로 쓰면 됩니다. 4時(よじ), 7時(しちじ), 9時(くじ)처럼 읽기가 특별한 시각에 주의하세요.',
    },
    {
      kind: 'verbTable',
      question: '일본어 동사의 종류를 구분하여 설명하고, 각 종류에 해당하는 예를 하나 이상 기입해 주세요.',
      choices: [],
      answerIndex: -1,
      rows: [
        {
          group: 1,
          label: '1그룹 동사 (5단 동사)',
          model: '어미가 う단(う·く·ぐ·す·つ·ぬ·ぶ·む·る)으로 끝나는 동사. 단, る로 끝나면 る 바로 앞이 あ·う·お단이다. (예외: 帰る, 入る, 走る, 知る, 切る는 모양은 2그룹 같지만 1그룹)',
          examples: '書く, 飲む, 話す, 待つ, 遊ぶ, 作る, 帰る',
        },
        {
          group: 2,
          label: '2그룹 동사 (1단 동사)',
          model: 'る로 끝나고, る 바로 앞 글자가 い단 또는 え단인 동사.',
          examples: '見る, 起きる, 食べる, 寝る, 教える',
        },
        {
          group: 3,
          label: '3그룹 동사 (불규칙 동사)',
          model: '활용이 불규칙한 동사로 する와 来る(くる) 두 개뿐이다. 「勉強する」처럼 명사+する도 3그룹이다.',
          examples: 'する, 来る(くる), 勉強する',
        },
      ],
      explanation: '예시 동사가 세 종류 모두 맞으면 정답입니다. 설명은 위의 모범 설명과 비교해 보세요.',
    },
    {
      kind: 'short',
      question: '그림이 의미하는 것을 일본어로 기입해 주세요.',
      image: 'images/mountain.svg',
      imageAlt: '산 그림',
      choices: [],
      answerIndex: -1,
      answer: 'やま (山)',
      acceptedAnswers: ['やま', '山', 'ヤマ', 'yama', 'やまです', '山です', 'やま(山)', '山(やま)'],
      explanation: '산은 일본어로 「山(やま)」입니다. 「富士山(ふじさん)」처럼 산 이름 뒤에서는 「さん」으로 읽기도 해요.',
    },
    {
      kind: 'short',
      question: '어머니라는 일본어 단어를 듣고 히라가나로 쓰시오.',
      audioText: 'おかあさん',
      audioLang: 'ja-JP',
      choices: [],
      answerIndex: -1,
      answer: 'おかあさん',
      acceptedAnswers: ['おかあさん'],
      explanation: '어머니는 「お母さん(おかあさん)」입니다. 「か」 뒤의 「あ」를 빠뜨리지 않도록 장음에 주의하세요. 자기 어머니를 남에게 말할 때는 「はは(母)」라고 해요.',
    },
  ],
};

document.getElementById('teacher-quiz').addEventListener('click', () => {
  showError('');
  renderQuiz(TEACHER_QUIZ);
});

// ---- 일본어 동사 그룹 판별 (사전형 기준) ----
const VERB_I_E_ROW = 'いきぎしじちぢにひびぴみりえけげせぜてでねへべぺめれ';
const VERB_A_U_O_ROW = 'あかがさざただなはばぱまやらわうくぐすずつづぬふぶぷむゆるおこごそぞとどのほぼぽもよろ';
// 2그룹처럼 생겼지만 1그룹인 동사
const VERB_G1_EXCEPT = ['帰る', '入る', '走る', '知る', '切る', '要る', '減る', '滑る', '喋る', '蹴る', '照る', '握る', '参る', '限る', '散る', '焦る', '混じる', '練る',
  'はいる', 'はしる', 'しる', 'すべる', 'しゃべる', 'ける', 'にぎる', 'まいる', 'かぎる', 'ちる', 'あせる', 'まじる'];
// 한자 한 글자 + る 인 2그룹 동사
const VERB_G2_KANJI = ['見る', '寝る', '着る', '出る', '似る', '煮る', '居る', '経る', '得る', '射る'];
// 히라가나만으로는 그룹을 정할 수 없는 동사 (예: きる = 着る 2그룹 / 切る 1그룹)
const VERB_AMBIGUOUS = ['きる', 'いる', 'かえる', 'へる', 'ねる'];

// 가능한 그룹 번호 배열을 돌려준다. 동사 사전형이 아니면 빈 배열.
function classifyVerb(word) {
  const w = word.replace(/[（(].*?[)）]/g, '').replace(/[。．.!！]/g, '').trim();
  if (!w) return [];
  if (/(ます|ました|ません)$/.test(w)) return []; // ます형은 사전형이 아님
  if (w === 'する' || w.endsWith('する') || w === 'くる' || w === '来る') return [3];
  if (VERB_AMBIGUOUS.includes(w)) return [1, 2];
  if (VERB_G1_EXCEPT.includes(w)) return [1];
  if (VERB_G2_KANJI.includes(w)) return [2];
  const last = w.at(-1);
  if ('うくぐすつぬぶむ'.includes(last)) return [1];
  if (last === 'る' && w.length >= 2) {
    const prev = w.at(-2);
    if (VERB_I_E_ROW.includes(prev)) return [2];
    if (VERB_A_U_O_ROW.includes(prev)) return [1];
    if (/\p{Script=Han}/u.test(prev)) return [1];
  }
  return [];
}

function renderVerbTable(q, finish) {
  const wrap = document.createElement('div');
  wrap.className = 'verb-table';

  const head = document.createElement('div');
  head.className = 'vt-row vt-head';
  head.innerHTML = '<span>종류</span><span>설명</span><span>예 (사전형, 쉼표로 구분)</span>';
  wrap.append(head);

  const fields = q.rows.map((row) => {
    const r = document.createElement('div');
    r.className = 'vt-row';

    const label = document.createElement('strong');
    label.textContent = row.label;

    const explain = document.createElement('textarea');
    explain.rows = 2;
    explain.placeholder = '이 종류의 특징을 설명하세요';

    const ex = document.createElement('input');
    ex.type = 'text';
    ex.autocomplete = 'off';
    ex.placeholder = '예: ○○る, ○○く';

    const fb = document.createElement('p');
    fb.className = 'vt-feedback';

    r.append(label, explain, ex, fb);
    wrap.append(r);
    return { row, explain, ex, fb };
  });

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'check';
  btn.textContent = '제출';

  const msg = document.createElement('p');
  msg.className = 'error';
  msg.hidden = true;

  btn.addEventListener('click', () => {
    const empty = fields.find((f) => !f.explain.value.trim() || !f.ex.value.trim());
    if (empty) {
      msg.textContent = '모든 종류의 설명과 예를 채워 주세요.';
      msg.hidden = false;
      (empty.explain.value.trim() ? empty.ex : empty.explain).focus();
      return;
    }
    msg.hidden = true;

    let allOk = true;
    for (const f of fields) {
      const words = f.ex.value.split(/[,、，\s]+/).filter(Boolean);
      const problems = [];
      for (const word of words) {
        const groups = classifyVerb(word);
        if (groups.includes(f.row.group)) continue;
        if (groups.length === 0) problems.push(`「${word}」은(는) 동사 사전형으로 보이지 않아요.`);
        else problems.push(`「${word}」은(는) ${groups.join('·')}그룹 동사예요.`);
      }
      const ok = problems.length === 0;
      if (!ok) allOk = false;
      f.ex.classList.add(ok ? 'correct' : 'wrong');
      f.fb.textContent = (ok ? '예시 정답. ' : problems.join(' ') + ' ')
        + `\n모범 설명: ${f.row.model}\n모범 예: ${f.row.examples}`;
      f.explain.disabled = true;
      f.ex.disabled = true;
    }
    btn.disabled = true;
    finish(allOk);
  });

  wrap.append(btn, msg);
  return wrap;
}

// ---- 듣기 문제: 브라우저 음성 합성으로 읽어 준다 (API 사용 없음) ----
function speak(text, lang, rate, warnEl) {
  if (!('speechSynthesis' in window)) {
    warnEl.textContent = '이 브라우저는 음성 듣기를 지원하지 않습니다. Chrome이나 Edge를 써 주세요.';
    warnEl.hidden = false;
    return;
  }
  const voices = speechSynthesis.getVoices();
  if (!voices.length && !speak.waited) {
    // 음성 목록이 아직 안 불러와졌으면 잠깐 기다렸다가 다시 시도한다.
    speak.waited = true;
    let done = false;
    const retry = () => {
      if (done) return;
      done = true;
      speechSynthesis.removeEventListener('voiceschanged', retry);
      speak(text, lang, rate, warnEl);
    };
    speechSynthesis.addEventListener('voiceschanged', retry);
    setTimeout(retry, 1000);
    return;
  }
  const prefix = lang.slice(0, 2);
  const voice = voices.find((v) => v.lang.replace('_', '-').startsWith(prefix));
  if (voices.length && !voice) {
    warnEl.textContent = '이 컴퓨터에 일본어 음성이 없어서 발음이 이상할 수 있습니다. Windows 설정 > 시간 및 언어 > 음성에서 일본어 음성을 추가해 주세요.';
    warnEl.hidden = false;
  }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang;
  u.rate = rate;
  if (voice) u.voice = voice;
  speechSynthesis.speak(u);
}

function renderListen(q) {
  const wrap = document.createElement('div');
  wrap.className = 'listen';

  const warn = document.createElement('p');
  warn.className = 'listen-warn';
  warn.hidden = true;

  const make = (label, rate) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'listen-btn';
    b.textContent = label;
    b.addEventListener('click', () => speak(q.audioText, q.audioLang || 'ja-JP', rate, warn));
    return b;
  };

  wrap.append(make('🔊 듣기', 0.9), make('🐢 천천히 듣기', 0.6), warn);
  return wrap;
}

// 일부 브라우저는 음성 목록을 늦게 불러오므로 미리 요청해 둔다.
if ('speechSynthesis' in window) speechSynthesis.getVoices();

// ---- 화면 모드: 서버 설정에 따라 퀴즈 만들기 화면 또는 학생용 일본어 문제 화면 ----
async function setupMode() {
  let aiEnabled = false;
  try {
    const res = await fetch('/api/config');
    if (res.ok) aiEnabled = (await res.json()).aiEnabled === true;
  } catch { /* 설정을 못 불러오면 학생용 화면으로 연다 */ }

  if (aiEnabled) {
    document.querySelectorAll('.ai-only').forEach((el) => { el.hidden = false; });
    document.getElementById('notice').textContent =
      '무료 API에서는 사진과 학습 자료가 Google의 서비스 개선에 쓰일 수 있습니다. 자료에 개인정보가 들어가지 않게 해 주세요. 학번과 이름은 이 화면에만 표시되고 Gemini로 보내지 않습니다.';
    return;
  }

  // 학생용: 일본어 문제만 바로 보여준다.
  document.getElementById('page-title').textContent = '일본어 문제 풀기';
  document.title = '일본어 문제';
  renderQuiz(TEACHER_QUIZ, { scroll: false });
}

setupMode();
