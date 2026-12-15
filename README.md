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
- **Status:** Stages 1–5 are built (environment, cameras, racks, servers, component inspection, liquid-cooling architecture, a real-time transient thermal simulation, and the 2N electrical chain). Stages 6–9 are planned.
- **Simulation:** the **Cooling** tab has run/pause, 1×/10×/60× speed, Settle (jump to steady state), live charts and an event log. Trip a pump or change a setpoint and watch the loop respond.
- **Power:** the **Power** tab has scenario controls (utility A/B, generator fail-to-start, UPS fault, site-wide outage, battery size, UPS modules, busway rating, CDU pumps on UPS), a live single-line diagram, per-side and per-busway tables, PUE and charts. Click any electrical cabinet, busway, rack PDU or server PSU in 3D for live values.
- **Cooling controls:** open the **Cooling** tab in the left panel to change IT load, setpoints, pump speed and pump availability. Click any pipe, cold plate or CDU to read its coolant temperature, flow, velocity and pressure.
