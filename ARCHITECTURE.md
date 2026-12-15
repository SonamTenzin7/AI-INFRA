# AI Data Centre Engineering Simulator — Architecture

## 1. Goals that shape the architecture

1. **The 3D scene is the main surface for learning.** Panels explain what is in the scene. They do not replace it.
2. **One source of truth for physics.** Every number shown on screen (temperatures, flows, kW) comes from pure TypeScript functions in `src/sim/`. The same functions drive the 3D visuals, the dashboard and the calculator. Nothing is animated at random.
3. **Hardware numbers can be traced to a source.** Each hardware value in `src/data/hardware.ts` has a `status`:
   - `datasheet`: from an NVIDIA product page or datasheet.
   - `reported`: from public NVIDIA or OEM statements; check it against the current datasheet.
   - `assumption`: an educational assumption, shown with a badge in the UI.
4. **Educational models are labelled as simplified.** The UI always separates them from OEM-certified engineering calculations.

## 2. Technology

| Concern | Choice | Reason |
|---|---|---|
| Build | Vite + React 19 + TypeScript | Fast HMR, strict types |
| 3D | three.js + React Three Fiber + Drei | Declarative scene graph; OrbitControls / PointerLockControls / Html / Lightformer |
| State | Zustand (+ `persist` for bookmarks and progress) | Shared between the scene and the DOM UI without React context churn |
| UI | Tailwind CSS v4 | Dense, light engineering-style panels. Light-only theme: `src/index.css` mirrors the Tailwind colour scales (50↔950 … 400↔600, white↔black) in `@theme`, so the components' colour classes keep their roles on a light surface |
| Charts | Recharts (Stage 6) | Live time-series |
| Tests | Vitest | Physics and budget functions are pure and unit-tested |
| Renderer | WebGL2 now; WebGPU opt-in later | Drei helpers depend on WebGL. A WebGPU path (`three/webgpu`) is planned as an opt-in flag once the scene uses only node-compatible materials. |

**Performance on Apple Silicon:**
- Geometries and materials are shared, so the GPU holds one copy of each.
- Level of detail: only the selected rack renders detailed server faces, and only the pulled-out server renders its internals.
- One shadow-casting light. Decorative meshes have `raycast` disabled.
- DPR is capped at 1.75.
- The environment lighting is generated locally from Lightformers, so no HDR file is downloaded.
- The realistic hall surfaces (600 mm raised-floor tiles, perforated cold-aisle tiles, epoxy plant floor) are small procedural CanvasTextures from `src/scene/textures.ts`, so no image files are downloaded. Lighting is a hemisphere light, one shadowing key light and six cold-aisle point lights.

## 3. Folder and component hierarchy

```
src/
  data/
    hardware.ts      B200 / B300 system specs, each with status and source
    knowledge.ts     Component knowledge base: what / why / interactions / engineering
    layout.ts        Hall layout: pods, rows, racks, rack items, camera framings, collision boxes
  sim/
    coolant.ts       Q = ṁ·cp·ΔT, fluid properties, flow and ΔT solvers (+ tests)
    rack.ts          Rack budget: power, GPUs, heat split liquid/air, flow requirement (+ tests)
    cooling.ts       steady-state loop model: pump/system curves, ε-NTU CDU HX, pressures, per-rack/server/GPU flows (+ tests)
    probe.ts         coolant readings at any clicked pipe / cold plate / CDU
    useCooling.ts    memoised model shared by the scene and the UI
    thermal.ts       transient lumped-capacitance loop + GPU model (+ tests)
    engine.ts        real-time runner, history, live merge into the CoolingState shape
    power.ts         2N power chain (utility → PSU): sources, ATS, UPS/battery state machines, busway breakers, losses, PUE (+ tests)
    alarms.ts        alarm conditions, on-delay, ack/clear state machine (+ tests)
    world.ts         headless coupled world (thermal + power + faults) for design runs and tests
    faults.ts        fault-lab parameters, the 10-fault catalogue and engineering briefings (+ coupled tests)
  design/
    design.ts        design data model, brief, site shell, validation
    evaluate.ts      budgets and capacity checks on the draft hall (+ tests)
    suite.ts         simulation scenarios run headless on the draft (+ tests)
    report.ts        risk register, assumption register, HTML engineering report
    build.ts         build a design into the live hall / restore the reference hall
  learn/
    types.ts         module / demo / calculator / quiz / challenge / assignment model
    modulesA.ts      modules 1–6;  modulesB.ts  modules 7–12
    curriculum.ts    module list, gating rules, step latching (+ tests that solve every challenge in the live engine)
    run.ts           runs demo steps against the real stores; builds the live challenge context
    helpers.ts       read-only checks used by challenge steps
  store/
    useAppStore.ts   camera mode, selection, rack/server interaction state, bookmarks
  scene/
    Scene.tsx        <Canvas>, lights, environment, fog
    CameraRig.tsx    orbit + WASD, first-person walk with collision, smooth camera moves
    WalkPicker.tsx   centre-screen picking while the pointer is locked
    Hall.tsx         floor, walls, containment, ceiling lights, zone labels
    Rack.tsx         rack frame, door, rear manifolds, rack PDUs, item faces
    RackItem.tsx     server / switch faces; slides out on rails
    ServerInternals.tsx  HGX baseboard, GPU modules + cold plates, NVSwitch, CPUs, DIMMs,
                         NVMe, NICs, PSUs, fans, internal coolant tubing, quick-disconnects
    Cdu.tsx          in-row CDU with opening door and internals (pumps spin at the model's rpm)
    flow.ts          flow shader (chevrons move at real velocity, colour = temperature)
    FlowSync.tsx     pushes model temperatures/velocities into the pipe materials
    Facility.tsx     network racks, electrical room, mechanical room, utility yard
    Overhead.tsx     TCS supply/return headers, facility water, busway, fibre trays
    Pickable.tsx     common hover/click wrapper (also usable from WalkPicker)
    materials.ts     shared materials
  ui/
    TopBar.tsx       title, breadcrumb, camera mode
    LeftPanel.tsx    navigation, legend, bookmarks, build status
    Inspector.tsx    knowledge-base card for the selected component
    RackPanel.tsx    rack contents and live rack budget
    SpecCard.tsx     B200 vs B300 comparison with source badges
    Learn.tsx        course map, module view (lesson, demos, calculators, quiz, challenge, assignment)
    DesignStudio.tsx design project: brief, racks & layout, loops, plant, electrical, checks, simulate, report
    GpuExplorer.tsx  3D Blackwell package explorer + chip-level B200/B300 table (data in data/gpuArch.ts)
    HoverTip.tsx     cursor tooltip; WalkOverlay.tsx crosshair and lock prompt
```

## 4. Interaction model (Stages 1–2)

```
Hall (orbit or walk)
 └─ click rack ─────────► Rack view (camera moves to the rack front)
     └─ click door ─────► door swings open
         └─ click server ► server slides out on its rails (camera follows)
             └─ "Open chassis" ► lid lifts off
                 └─ click part ► Inspector: name · what · why · interactions · engineering
```
`Esc` / "Back" goes up one level. Every inspectable object can be bookmarked.

## 5. Simulation model (overview — built from Stage 3 onwards)

**Steady state (all stages):**
- Heat to the coolant is `Q_liq = f_liq · P_IT`. Here `f_liq` is the share of heat captured by the cold plates (an assumption, typically 0.7–0.9 for cold-plate DLC). The rest, `Q_air = (1-f_liq)·P_IT`, goes to the room air.
- Mass flow: `ṁ = Q / (cp·ΔT)`. Volumetric flow: `V̇ = ṁ / ρ`.
- Coolant outlet temperature: `T_out = T_in + Q / (ṁ·cp)`.
- CDU: a liquid-to-liquid heat exchanger modelled with the ε-NTU method, `Q_hx = ε·C_min·(T_tcs,ret − T_fws,sup)`.
- Pump affinity laws: `Q ∝ N`, `Δp ∝ N²`, `P_shaft ∝ N³`. The system curve is `Δp = k·V̇²`, and the operating point is where the pump curve meets it.
- GPU case temperature: `T_case = T_coolant,local + P_gpu · R_th,cp`. `R_th,cp` (the cold-plate thermal resistance, in K/W) is an assumption and depends on flow, `R ∝ V̇^-0.8`.

**Transient (Stage 4):** each GPU, cold plate and coolant node has a lumped heat capacity `C·dT/dt = Σ Q_in − Σ Q_out`. The model is integrated with a fixed-step semi-implicit Euler solver at 20 Hz, separate from the render loop. This shows realistic time constants when a pump trips.

**Power (Stage 5, `src/sim/power.ts`):** a 2N topology with two independent sides. Each side runs utility (11 kV) → transformer (5 MVA) → LV board ← generator via ATS → UPS (1 MW modules, Li-ion battery) → output PDU → one busway per row → rack PDU → 2 of the server's 4 PSUs.
- Every 50 ms step, the model calculates three-phase currents `I = P/(√3·V_LL·PF)`, busway `3·I²·R` loss and voltage drop, transformer `P0 + Pk·(S/Sr)²` loss, UPS loss from an efficiency-vs-load curve, PSU loss from the 80 PLUS Titanium minimums, and battery state of charge `dSOC/dt = −P_batt/E`.
- Timed state machines run detect → generator start → ATS transfer → UPS walk-in → retransfer, plus the UPS overload/fault transfer to static bypass.
- Busway breakers use an educational inverse-time curve `t = k/((I/In)²−1)`.
- Coupling to the thermal model (one step per tick, power first): CDU pump A/B are fed from side A/B (from the UPS or the LV board, user choice). A row with no live feed shuts its servers down. A row on one feed caps GPU power to what two 6.6 kW PSUs can deliver.
- `PUE = facility input / IT input`. Cooling-plant power is an assumption per kW of liquid and air heat.

**PUE:** `(P_IT + P_cooling + P_losses) / P_IT`.

**Alarms (Stage 6, `src/sim/alarms.ts`):** every 0.25 s of simulated time the model evaluates conditions against user thresholds, after ISA-18.2 practice:
- **Conditions:** GPU and CPU temperature, flow below what the design ΔT needs, setpoint not held, CDU utilisation, pump failure (warning with a running standby, critical without), leak rope sensor, expansion-tank low and low-low levels, rack power vs rating, UPS on battery/bypass/off, generator failed, busway loading or trip, single feed, and power-capped GPUs.
- **States and handling:** a 2 s on-delay before raising; active-unacknowledged → acknowledged → cleared, and a condition that clears unacknowledged stays listed until acknowledged; escalation re-annunciates; the history keeps the last 100.
- **Physics added for it:**
  - CPU lumped nodes (350 W per CPU from Intel ARK, cold-plate R ∝ V̇^-0.8).
  - Loop inventory with a 60 L expansion tank. A leak drains it, the rope sensor alarms after 0.5 L, and at low-low level the CDU stops its pumps.

**Fault lab (Stage 7, `src/sim/faults.ts`, `src/ui/FaultLab.tsx`):** a fault only changes a physical parameter; the thermal, electrical and alarm models compute the consequences.

| # | Fault | What it changes in the model |
|---|---|---|
| 1 | Cooling pump failure | pump availability per CDU (A, B or both); duty/standby failover runs as before |
| 2 | Coolant leakage | leak at a rack drains the loop inventory → rope sensor → tank low → low-low pump trip |
| 3 | Blocked coolant pipe | CDU strainer: system-curve multiplier `1 + share·((1/(1−b))²−1)` → lower flow, higher head. Rack hose: branch flow factor `1/√(1+K)`; flow is re-balanced across the row |
| 4 | High GPU temperature | one server's cold-plate R × 2 / 3 / 20 (TIM ageing, pump-out, air lock); the server is split into its own thermal group |
| 5 | CDU failure | valve stuck closed (actual 0 % vs commanded), HX fouling (UA × 0.3), or controller trip (pumps off, valve closed) |
| 6 | Chiller failure | facility-water plant node `C·dT/dt = Q_in − Q_dry − Q_chiller`; dry coolers reject `UA·(T_ret − T_outdoor)`, chillers trim the rest |
| 7 | UPS failure | internal fault → static bypass, or output lost → side dead (2N: other side carries all load, B300 caps, pump failover) |
| 8 | Power supply failure | 1–4 PSUs failed on one server (PSU1/2 on feed A first): PSUs on line set the GPU power cap or switch the server off |
| 9 | Network switch failure | compute-fabric leaf or frontend ToR down → that pod's synchronous job stalls; GPUs drop to 15 % TDP; restart from checkpoint after 30 s |
| 10 | Excessive rack power | 1–2 unplanned servers added in U35–U42: rack, busway and CDU loads rise; flow per server falls |

Supporting model changes:
- **GPU groups per rack and type.** A server-level fault splits that server into its own group. Alarms aggregate back to one per row and type, pointing at the worst rack.
- **Facility-water plant.** Dry coolers plus 2 × 2 MW trim chillers (COP 5), a 15 m³ buffer, and an outdoor temperature control (default 18 °C, so the chillers are normally idle). Chiller electrical power is included in PUE.
- **Workload.** One synchronous training job per pod. Losing any GPU group (thermal shutdown or no power), or a switch, stalls the whole pod. Utilisation counts stalled GPUs as zero.

Each fault card in the UI has injection controls, live readouts and a recovery action. It also has the six-part briefing: what happened, why, what is affected, how the system responds, how to diagnose it and how to prevent it. **Recover all** clears every fault, refills the loops, resets breakers and resets the GPUs.

**Curriculum (Stage 8, `src/learn/`, `src/ui/Learn.tsx`):** content is data; the UI and the tests read the same module objects.
- **Demos** are lists of actions (`baseline`, `pull`, `cooling`, `faults`, `fly`, …) that `runActs` applies to the real app store and simulation. Nothing is scripted animation.
- **Challenges** are ordered predicates over a live context: the simulation snapshot, the parameters, the alarm configuration and the view state. The UI polls them every 0.4 s, and steps latch in order. Time-dependent goals (for example module 12's hot day) also require sustained simulated time, so a challenge can't be passed before the physics has responded.
- **Gating:**
  - a module's knowledge check (≥ 80 %) opens its challenge and assignment;
  - a complete module (quiz, challenge and assignment) opens the next;
  - the 3D environment and all panels are never locked.
- **Tests:** `curriculum.test.ts` checks the structure (12 modules, valid quiz keys, rack/item/KB references). It also checks the gating rules. For every module it runs the reference solution through `runActs` and the headless `runFor` engine step, and asserts that the challenge is not already complete at baseline and is complete after the solution.
- **GPU explorer:** schematic geometry, not to scale. Every figure comes from NVIDIA's Blackwell Ultra technical blog or the Blackwell architecture page. Values NVIDIA does not publish for B200 (SM count, cores per SM, HBM stack details) are shown as "not stated" rather than inferred.

**Design project (Stage 9, `src/design/`, `src/ui/DesignStudio.tsx`):**
- **Layout is data.** `RACKS` is built from a `HallSpec` (rack contents per row). `setRacks` replaces it in place and bumps `layoutEpoch()`; every cache derived from the layout checks the epoch (power rows, thermal rows, steady cooling).
- **Evaluation without touching the live hall.** `withLayout(spec, fn)` installs the draft hall, runs the models synchronously, then restores the live hall. The design studio uses it for live budgets and checks. The simulation suite uses it for six scenarios on a headless `World` (`src/sim/world.ts`, the same step sequence as the engine), about 1 s in total.
- **Build in hall** stores the spec (persisted; re-applied when the store rehydrates, before the engine initialises), sets the cooling and electrical parameters and re-settles the simulation. Scene parts that read the layout re-render on `hallVersion`, and `<Html>` labels stay mounted. Curriculum demos restore the reference hall first.
- **Plant sizing** (dry-cooler UA, chiller count and size) is part of `CoolingParams`, so designs, the fault lab and alarms all use the installed plant.
- **Report:** a self-contained HTML document built from the same evaluation and results, with the assumption register drawn from the hardware and model constants (status and what to validate against).

## 6. Development roadmap

| Stage | Scope | Status |
|---|---|---|
| 1 | Hall environment, orbit + walk cameras, WASD, picking, zone labels | **Built** |
| 2 | Racks, B200/B300 HGX servers, door → pull-out → open chassis → inspect, knowledge base, spec comparison, rack budget, bookmarks | **Built** |
| 3 | Liquid-cooling architecture: CDUs you can open (HX, N+1 pumps, filter, tank, valve), flow-shaded TCS/FWS loops with chevrons that move at the computed velocity and colour by temperature, pipe probes, steady-state loop model and controls | **Built** |
| 4 | Transient thermal solver (lumped capacitance, 50 ms fixed step, 1×/10×/60×), pump spin-down and 5 s failover, PI-controlled FWS valve, GPU throttling and latched shutdown, live 3D/probes/panels, event log and live charts | **Built** |
| 5 | Power chain model + scene (utility → GPU), UPS events | **Built** |
| 6 | Dashboard (KPI tiles, 6 live charts, per-row table, rack power map), alarm system (on-delay, ack, escalation, history, configurable thresholds, 3D beacons), CPU thermal nodes, coolant leak + expansion-tank model, rack configurator | **Built** |
| 7 | Fault lab: 10 injectable faults driving the physics, live readouts, six-part engineering briefing per fault, recovery actions; facility-water plant (dry coolers + chillers), per-pod job model, per-rack/per-server thermal groups, scene markers | **Built** |
| 8 | 12 curriculum modules: lessons, live 3D demos, calculators, knowledge checks, simulation-checked challenges, assignments; gating; GPU architecture explorer | **Built** |
| 9 | Facility design project: brief and shell, rack builds and layout, CDU/plant/electrical sizing, live calculation lab and capacity checks, coupled simulation suite, build-in-hall, HTML engineering report and design import/export | **Built** |
