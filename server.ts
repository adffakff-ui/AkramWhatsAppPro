import http from 'http';
import path from 'path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';
import { registerTextBeePhoneAuthRoutes, type AuthenticatedRequest } from './server/textbeeSms';

dotenv.config();

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const port = Number(process.env.PORT || 3000);

  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as AuthenticatedRequest).rawBody = buf;
      },
    })
  );

  // Serve APK download route explicitly
  app.use(
    '/downloads',
    express.static(path.resolve('public/downloads'), {
      setHeaders: (res) => {
        res.setHeader('Content-Type', 'application/vnd.android.package-archive');
        res.setHeader('Content-Disposition', 'attachment; filename="AkramWhatsAppPro.apk"');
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

      // Format conversation history if any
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

  // Create Vite server in middleware mode bound to the same HTTP server
  const disableHmr = process.env.DISABLE_HMR === 'true';
  const vite = await createViteServer({
    server: {
      middlewareMode: true,
      allowedHosts: true,
      hmr: disableHmr ? false : { server: httpServer },
      ws: { server: httpServer },
    },
    appType: 'spa',
  });

  app.use(vite.middlewares);

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Akram WhatsApp Pro server running at http://localhost:${port}`);
  });
}

startServer();
