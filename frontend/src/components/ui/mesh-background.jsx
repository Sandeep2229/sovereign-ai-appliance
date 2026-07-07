import { MeshGradient } from "@paper-design/shaders-react"

export default function MeshBackground() {
  return (
    <div className="fixed inset-0 z-0 pointer-events-none">
      <MeshGradient
        style={{ height: "100vh", width: "100vw" }}
        distortion={0.5}
        swirl={0.05}
        offsetX={0}
        offsetY={0}
        scale={1}
        rotation={0}
        speed={0.4}
        colors={["#0B0D12", "#151a2e", "#1d2b52", "#4F7CFF"]}
      />
      <div className="absolute inset-0 bg-ink/40" />
    </div>
  )
}
