# HubBarber SaaS — Gestão e Agendamento para Barbearias

Plataforma SaaS multi-unidades para agendamento online, programa de fidelidade, promoções e gestão de barbearias, integrada com **Firebase Authentication (Google)** e **Cloud Firestore**.

## Stack

- **Frontend:** React 19, TypeScript, Tailwind CSS v4, Vite 8
- **Banco e Autenticação:** Firebase Auth (Google Sign-In) + Cloud Firestore (`firebase-applet-config.json`)
- **Regras de Segurança:** `firestore.rules`

## Desenvolvimento Local

```bash
npm install
npm run dev
```

Para validar build e tipos antes de enviar ao GitHub:

```bash
npm run lint
npm run build
```

## Publicação no GitHub + Netlify

1. Envie o repositório para o **GitHub** (`.gitignore` já protege `.env*`, `node_modules/`, `dist/` e pastas locais).
2. No **Netlify**, clique em **Add new site -> Import an existing project** e selecione seu repositório.
3. O arquivo `netlify.toml` já configura automaticamente:
   - **Build command:** `npm run build`
   - **Publish directory:** `dist`
   - **Node version:** `22`
   - **Redirecionamento SPA:** `/* -> /index.html` (`public/_redirects`)
   - **Header `Cross-Origin-Opener-Policy: same-origin-allow-popups`:** necessário para o login com Google (`signInWithPopup`).
4. **Passo obrigatório no Firebase após o deploy no Netlify:**
   - Acesse o **Firebase Console** -> **Authentication** -> **Settings** -> **Authorized domains** (Domínios autorizados).
   - Adicione o domínio gerado pelo Netlify (ex.: `seu-app.netlify.app` e seu domínio personalizado, se houver). Sem isso, o login com Google será bloqueado no domínio publicado.
