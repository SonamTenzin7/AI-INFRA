import { Scene } from './scene/Scene'
import { HoverTip } from './ui/HoverTip'
import { Inspector } from './ui/Inspector'
import { LeftPanel } from './ui/LeftPanel'
import { TopBar } from './ui/TopBar'
import { WalkOverlay } from './ui/WalkOverlay'
import { Dashboard } from './ui/Dashboard'
import { AlarmBanner } from './ui/Annunciator'
import { GpuExplorer } from './ui/GpuExplorer'
import { DesignStudio } from './ui/DesignStudio'

export default function App() {
  return (
    <div className="relative h-full w-full">
      <div className="absolute inset-0">
        <Scene />
      </div>
      <TopBar />
      <LeftPanel />
      <Inspector />
      <Dashboard />
      <GpuExplorer />
      <DesignStudio />
      <AlarmBanner />
      <WalkOverlay />
      <HoverTip />
    </div>
  )
}
