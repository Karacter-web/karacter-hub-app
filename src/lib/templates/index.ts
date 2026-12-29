export type TemplateId = 'vite-react' | 'node' | 'static' | 'blank'

export type TemplateFile = {
  path: string
  contents: string
}

export type ProjectTemplate = {
  id: TemplateId
  name: string
  description: string
  files: readonly TemplateFile[]
}

const viteReactTemplate: ProjectTemplate = {
  id: 'vite-react',
  name: 'Vite + React + TypeScript',
  description: 'A React starter powered by Vite and TypeScript.',
  files: [
    {
      path: 'package.json',
      contents: `{
  "name": "vite-react-project",
  "private": true,
  "version": "0.0.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc -b && vite build",
    "preview": "vite preview"
  },
  "dependencies": {
    "react": "^19.0.0",
    "react-dom": "^19.0.0"
  },
  "devDependencies": {
    "@types/react": "^19.0.0",
    "@types/react-dom": "^19.0.0",
    "@vitejs/plugin-react": "^4.3.0",
    "typescript": "~5.7.0",
    "vite": "^6.0.0"
  }
}
`,
    },
    {
      path: 'index.html',
      contents: `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Vite + React</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`,
    },
    {
      path: 'vite.config.ts',
      contents: `import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
})
`,
    },
    {
      path: 'tsconfig.json',
      contents: `{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "jsx": "react-jsx",
    "strict": true,
    "skipLibCheck": true,
    "noEmit": true
  },
  "include": ["src"]
}
`,
    },
    {
      path: 'src/main.tsx',
      contents: `import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
`,
    },
    {
      path: 'src/App.tsx',
      contents: `export default function App() {
  return (
    <main className="app">
      <h1>Vite + React + TypeScript</h1>
      <p>Edit src/App.tsx to start building.</p>
    </main>
  )
}
`,
    },
    {
      path: 'src/index.css',
      contents: `:root {
  font-family: system-ui, sans-serif;
  color: #e8e9ed;
  background: #111215;
}

body {
  margin: 0;
}

.app {
  max-width: 720px;
  margin: 0 auto;
  padding: 48px 24px;
}
`,
    },
    {
      path: 'README.md',
      contents: `# Vite + React + TypeScript

Run \`npm install\` and \`npm run dev\` to start the development server.
`,
    },
  ],
}

const nodeTemplate: ProjectTemplate = {
  id: 'node',
  name: 'Plain Node script',
  description: 'A minimal Node.js project with one runnable script.',
  files: [
    {
      path: 'package.json',
      contents: `{
  "name": "node-script-project",
  "private": true,
  "version": "0.0.0",
  "type": "module",
  "scripts": {
    "start": "node index.js"
  }
}
`,
    },
    {
      path: 'index.js',
      contents: `const message = 'Hello from Node'

console.log(message)
`,
    },
    {
      path: 'README.md',
      contents: `# Plain Node script

Run \`npm start\` to execute index.js.
`,
    },
  ],
}

const staticTemplate: ProjectTemplate = {
  id: 'static',
  name: 'Static HTML/CSS/JS',
  description: 'A simple static page with HTML, CSS, and JavaScript.',
  files: [
    {
      path: 'index.html',
      contents: `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Static project</title>
    <link rel="stylesheet" href="./styles.css" />
    <script src="./script.js" defer></script>
  </head>
  <body>
    <main>
      <h1>Static HTML/CSS/JS</h1>
      <button type="button">Click me</button>
      <p id="message"></p>
    </main>
  </body>
</html>
`,
    },
    {
      path: 'styles.css',
      contents: `body {
  margin: 0;
  font-family: system-ui, sans-serif;
  color: #e8e9ed;
  background: #111215;
}

main {
  max-width: 720px;
  margin: 0 auto;
  padding: 48px 24px;
}

button {
  padding: 8px 12px;
}
`,
    },
    {
      path: 'script.js',
      contents: `const button = document.querySelector('button')
const message = document.querySelector('#message')

button?.addEventListener('click', () => {
  if (message) message.textContent = 'Hello from JavaScript'
})
`,
    },
    {
      path: 'README.md',
      contents: `# Static HTML/CSS/JS

Open index.html in a browser or serve this folder with any static server.
`,
    },
  ],
}

const blankTemplate: ProjectTemplate = {
  id: 'blank',
  name: 'Blank',
  description: 'Start with an empty project and a README.',
  files: [
    {
      path: 'README.md',
      contents: `# Blank project

Start building here.
`,
    },
  ],
}

export const projectTemplates: readonly ProjectTemplate[] = [
  viteReactTemplate,
  nodeTemplate,
  staticTemplate,
  blankTemplate,
]

export function getProjectTemplate(id: TemplateId): ProjectTemplate {
  const template = projectTemplates.find((candidate) => candidate.id === id)
  if (!template) throw new Error(`Unknown project template: ${id}`)
  return template
}
