# TARMAC Civic

A foundation for Bengaluru’s road engineering and transparent micro-tendering platform. The client previews the Asphalt & Signal design system with sample data and route shells.

## Local development

Requires npm and Node.js 20.19+ on the 20.x line, or Node.js 22.12 or newer.

```sh
npm ci
npm run dev
```

- Open http://localhost:5173 for the React client.
- Check http://localhost:5000/api/health for the Express boot endpoint.
- The header connects through Vite’s same-origin `/ws` proxy.
- Run `npm run build` for the production client bundle.
- Copy `server/.env.example` to `server/.env` when you need local configuration. The scaffold starts without PostgreSQL or an Agnes API key.

The root package uses the official WebAssembly build of Rollup so Vite runs on systems that block native Rollup modules.

The manifest and icons provide the basic PWA metadata. Offline caching, authentication, data persistence, and workflow logic are outside this scaffold.
