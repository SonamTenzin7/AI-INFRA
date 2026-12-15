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
- **Status:** Stages 1–3 are built (environment, cameras, racks, servers, component inspection, liquid-cooling architecture with a steady-state loop model). Stages 4–9 are planned.
- **Cooling controls:** open the **Cooling** tab in the left panel to change IT load, setpoints, pump speed and pump availability. Click any pipe, cold plate or CDU to read its coolant temperature, flow, velocity and pressure.
