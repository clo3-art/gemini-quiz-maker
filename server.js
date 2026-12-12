import 'dotenv/config';
import express from 'express';
import multer from 'multer';
import { GoogleGenAI, Type } from '@google/genai';

const PORT = process.env.PORT || 3000;
const MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const API_KEY = process.env.GEMINI_API_KEY;
// Gemini 퀴즈 만들기 기능: 내 컴퓨터에서는 켜고, Vercel 배포에서는 끈다.
// ENABLE_AI_QUIZ=1 또는 0 으로 직접 정할 수도 있다.
const AI_ENABLED = process.env.ENABLE_AI_QUIZ
  ? process.env.ENABLE_AI_QUIZ === '1'
  : !process.env.VERCEL;

const ai = API_KEY ? new GoogleGenAI({ apiKey: API_KEY }) : null;

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 4 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (ALLOWED_TYPES.includes(file.mimetype)) cb(null, true);
    else cb(new Error('jpg, png, webp 이미지만 올릴 수 있습니다.'));
  },
});

const quizSchema = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING, description: '학습 내용의 짧은 제목' },
    summary: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '핵심 내용 요약 3~5줄',
    },
    questions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          kind: { type: Type.STRING, enum: ['mc', 'short'], description: 'mc는 5지선다 객관식, short는 단답형 주관식' },
          question: { type: Type.STRING },
          choices: { type: Type.ARRAY, items: { type: Type.STRING }, description: 'mc는 선택지 정확히 5개, short는 빈 배열' },
          answerIndex: { type: Type.INTEGER, minimum: -1, maximum: 4, description: 'mc는 정답 선택지의 0부터 시작하는 번호, short는 -1' },
          answer: { type: Type.STRING, description: '정답. mc는 정답 선택지 내용, short는 모범 답안(한 단어나 짧은 구)' },
          acceptedAnswers: { type: Type.ARRAY, items: { type: Type.STRING }, description: 'short에서 정답으로 인정할 다른 표현(동의어, 영어 표기 등). mc는 빈 배열' },
          explanation: { type: Type.STRING },
        },
        required: ['kind', 'question', 'choices', 'answerIndex', 'answer', 'acceptedAnswers', 'explanation'],
        propertyOrdering: ['kind', 'question', 'choices', 'answerIndex', 'answer', 'acceptedAnswers', 'explanation'],
      },
    },
  },
  required: ['title', 'summary', 'questions'],
  propertyOrdering: ['title', 'summary', 'questions'],
};

const LEVELS = { easy: '쉬움', normal: '보통', hard: '어려움' };

const app = express();
app.use(express.static('public'));
// Vercel에서는 정적 파일을 따로 서비스하므로 첫 화면 주소만 index.html로 보낸다.
app.get('/', (req, res) => res.redirect('/index.html'));

app.get('/api/config', (req, res) => res.json({ aiEnabled: AI_ENABLED }));

app.post('/api/quiz', (req, res) => {
  if (!AI_ENABLED) {
    return res.status(403).json({ error: '이 사이트에서는 퀴즈 만들기 기능을 쓸 수 없습니다.' });
  }
  upload.single('image')(req, res, async (uploadErr) => {
    if (uploadErr) {
      const msg = uploadErr.code === 'LIMIT_FILE_SIZE'
        ? '이미지는 4MB 이하만 올릴 수 있습니다.'
        : uploadErr.message;
      return res.status(400).json({ error: msg });
    }

    if (!ai) {
      return res.status(500).json({
        error: '서버에 API 키가 없습니다. .env 파일에 GEMINI_API_KEY를 넣고 서버를 다시 시작하세요.',
      });
    }

    const body = req.body || {};
    const text = (body.text || '').trim();
    const count = Math.min(Math.max(parseInt(body.count, 10) || 5, 1), 10);
    const level = LEVELS[body.level] || LEVELS.normal;
    const TYPE_RULES = {
      mc: `모든 문제를 5지선다형 객관식(kind "mc")으로 만든다.`,
      short: `모든 문제를 단답형 주관식(kind "short")으로 만든다.`,
      mix: `객관식(kind "mc")과 단답형 주관식(kind "short")을 절반 정도씩 섞는다.`,
    };
    const typeRule = TYPE_RULES[body.type] || TYPE_RULES.mc;

    if (!text && !req.file) {
      return res.status(400).json({ error: '사진을 올리거나 텍스트를 입력하세요.' });
    }

    const prompt = `너는 한국 학교의 친절한 선생님이야. 주어진 학습 자료(사진 또는 텍스트)를 보고 다음을 한국어로 만들어 줘.
1. 핵심 내용 요약 3~5줄
2. 난이도 "${level}"의 문제 ${count}개. ${typeRule}
   - 객관식: 선택지 정확히 5개, 정답 번호(0~4), answer에는 정답 선택지 내용. 정답 위치는 문제마다 고르게 섞는다.
   - 주관식: 답이 한 단어나 짧은 구로 딱 떨어지는 문제만 낸다. choices는 빈 배열, answerIndex는 -1, answer에는 모범 답안, acceptedAnswers에는 정답으로 인정할 다른 표현을 넣는다.
   - 모든 문제에 짧은 해설을 넣는다.
자료에 없는 내용은 지어내지 말고, 자료가 학습 내용이 아니면 title에 그 사실을 적고 questions는 빈 배열로 둬.`;

    const parts = [{ text: prompt }];
    if (req.file) {
      parts.push({
        inlineData: { mimeType: req.file.mimetype, data: req.file.buffer.toString('base64') },
      });
    }
    if (text) parts.push({ text: `학습 자료:\n${text.slice(0, 20000)}` });

    try {
      const response = await ai.models.generateContent({
        model: MODEL,
        contents: [{ role: 'user', parts }],
        config: {
          responseMimeType: 'application/json',
          responseSchema: quizSchema,
        },
      });
      res.json(JSON.parse(response.text));
    } catch (err) {
      console.error(err);
      const status = err.status || err.code;
      if (status === 429) {
        return res.status(429).json({
          error: '무료 사용 한도를 넘었습니다. 1분 정도 기다린 뒤 다시 시도하세요. (하루 한도를 넘었다면 내일 다시 됩니다.)',
        });
      }
      if (status === 400 || status === 403) {
        return res.status(status).json({ error: 'API 키나 모델 이름을 확인하세요. (' + (err.message || '') + ')' });
      }
      res.status(500).json({ error: '퀴즈를 만드는 중 오류가 생겼습니다. 다시 시도해 보세요.' });
    }
  });
});

// Vercel에서는 app을 내보내기만 하고, 내 컴퓨터에서는 직접 서버를 켠다.
if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`http://localhost:${PORT} 에서 실행 중 (모델: ${MODEL})`);
    if (!API_KEY) console.warn('경고: GEMINI_API_KEY가 설정되지 않았습니다. .env 파일을 확인하세요.');
  });
}

export default app;
