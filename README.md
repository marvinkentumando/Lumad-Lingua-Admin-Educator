# Lumad Lingua Admin

Administrative management console and telemetry dashboard for the **Lumad Lingua Mansaka** language learning ecosystem. This application provides robust tools for managing Mansaka language curricula, student learners, comprehensive dictionary entries, vocabulary databases, and real-time mastery telemetry.

---

## Key Features

- **Curriculum Management**: Create, edit, and organize structured learning modules, lessons, quizzes, and multimedia learning materials for Mansaka learners.
- **Learner Directory & Analytics**: Monitor student progress, engagement metrics, completion rates, and proficiency levels across different learning tracks.
- **Dictionary & Vocabulary Manager**: Manage Mansaka-English-Cebuano dictionary entries, audio pronunciations, contextual examples, semantic tags, and approval workflows.
- **Mastery Telemetry & Reports**: Real-time analytics dashboards tracking learning milestones, vocabulary retention, and assessment scores.
- **AI-Powered Tools**: Integrated Gemini API capabilities for generating contextual exercises, translation assistance, and vocabulary expansions.

---

## Technology Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Recharts, Lucide React, Motion
- **Backend**: Node.js, Express (`server.ts`)
- **AI & Integrations**: `@google/genai` (Gemini API), Firebase / Supabase data persistence

---

## Getting Started

### Prerequisites

- Node.js (v18+)
- npm or bun

### Installation

1. Install dependencies:
   ```bash
   npm install
   ```

2. Configure environment variables (copy `.env.example` to `.env` and configure required keys).

### Development

Run the development server:
```bash
npm run dev
```

### Build & Production

Build the production bundle:
```bash
npm run build
```

Start the production server:
```bash
npm start
```

### Testing & Quality Assurance

- Run type checking / linting:
  ```bash
   npm run lint
   ```
- Run test suite:
  ```bash
   npm run test
   ```

---

## License

Private and confidential. © Lumad Lingua.
