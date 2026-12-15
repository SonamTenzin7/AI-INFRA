# AI Data Centre Engineering Simulator

An interactive 3D learning environment for liquid-cooled NVIDIA B200 and B300 AI infrastructure.

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # physics + rack budget unit tests
npm run build
```

- **Architecture, simulation model and roadmap:** see [ARCHITECTURE.md](ARCHITECTURE.md).
- **Hardware values:** each one carries a `datasheet`, `verify` or `assumption` badge and a source. Hover a value in the spec table to see where it comes from.
- **Status:** Stages 1–2 are built (environment, cameras, racks, servers, component inspection). Stages 3–9 are planned.
