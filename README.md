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
- **Status:** Stages 1–7 are built (environment, cameras, racks, servers, component inspection, liquid-cooling architecture, a real-time transient thermal simulation, the 2N electrical chain, the engineering dashboard with alarms, and the fault laboratory). Stages 8–9 are planned.
- **Fault lab:** click **⚠ Fault lab** in the top bar (or the **Faults** tab). It covers ten faults: pump, leak, blocked pipe, hot GPU, CDU, chiller, UPS, PSU, network switch and excessive rack power.
  - Each fault has controls to inject it and live readouts of the values it affects.
  - Each has a briefing: what happened, why, what is affected, how the system responds, how to diagnose it and how to prevent it.
  - Each has repair and reset actions. **Recover all** returns everything to normal.
  - Run at 10× or 60× to see slow effects such as the chiller loss.
- **Simulation:** the **Cooling** tab has run/pause, 1×/10×/60× speed, Settle (jump to steady state), live charts and an event log. Trip a pump or change a setpoint and watch the loop respond.
- **Dashboard:** press **G** or click **Dashboard** in the top bar. It has four tabs:
  - **Overview:** live KPI tiles and charts.
  - **Rows:** per-loop table and rack power map.
  - **Rack configurator:** compare three rack builds side by side.
  - **Alarms:** active alarms with ack and go-to, history, and adjustable thresholds.

  The top-bar annunciator and a banner flag unacknowledged critical alarms, and beacons appear over alarmed racks and CDUs. Use **Cooling → Leak test** to inject a coolant leak.
- **Power:** the **Power** tab has scenario controls (utility A/B, generator fail-to-start, UPS fault, site-wide outage, battery size, UPS modules, busway rating, CDU pumps on UPS), a live single-line diagram, per-side and per-busway tables, PUE and charts. Click any electrical cabinet, busway, rack PDU or server PSU in 3D for live values.
- **Cooling controls:** open the **Cooling** tab in the left panel to change IT load, setpoints, pump speed and pump availability. Click any pipe, cold plate or CDU to read its coolant temperature, flow, velocity and pressure.
