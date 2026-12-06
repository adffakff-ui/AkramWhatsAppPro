import express from 'express';
import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';
import { registerTextBeePhoneAuthRoutes, type AuthenticatedRequest } from '../server/textbeeSms';

dotenv.config();

const app = express();

app.use(
  express.json({
    limit: '1mb',
    verify: (req, _res, buf) => {
      (req as AuthenticatedRequest).rawBody = buf;
    },
  })
);

// Register Phone OTP login & TextBee.dev SMS gateway routes
registerTextBeePhoneAuthRoutes(app);

// Initialize Gemini client if API key is present
const apiKey = process.env.GEMINI_API_KEY;
const ai = apiKey ? new GoogleGenAI({ apiKey }) : null;

// API route for Gemini AI chat
app.post('/api/gemini', async (req, res) => {
  try {
    const { message, history } = req.body;
    if (!ai) {
      return res.status(500).json({ error: 'مفتاح Gemini API غير متوفر في البيئة' });
    }

    const contents = history ? [...history, { role: 'user', parts: [{ text: message }] }] : [{ role: 'user', parts: [{ text: message }] }];

    const response = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: contents,
      config: {
        systemInstruction: 'أنت المساعد الذكي المدمج في تطبيق "واتساب أكرم" (Akram WhatsApp Pro). أنت مساعد ودود، ذكي، ومفيد جداً وتجيب باللغة العربية بأسلوب راقي وعصري ومتجاوب.',
      }
    });

    const replyText = response.text || 'عذراً، لم أتمكن من معالجة الطلب حالياً.';
    res.json({ reply: replyText });
  } catch (error: any) {
    console.error('Gemini API Error:', error);
    res.status(500).json({ error: error.message || 'حدث خطأ أثناء الاتصال بالذكاء الاصطناعي' });
  }
});

export default app;
