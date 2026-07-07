import { BrowserRouter, Routes, Route, NavLink } from "react-router-dom"
import StatusBar from "@/components/StatusBar"
import Documents from "@/pages/Documents"
import Ask from "@/pages/Ask"

function Nav() {
  const linkClass = ({ isActive }) =>
    `px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
      isActive ? "bg-ink text-white" : "text-ink/60 hover:bg-ink/5"
    }`

  return (
    <div className="relative z-20 max-w-5xl mx-auto px-6 pt-6 flex gap-2">
      <NavLink to="/" end className={linkClass}>
        Documents
      </NavLink>
      <NavLink to="/ask" className={linkClass}>
        Ask
      </NavLink>
    </div>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <StatusBar />
      <Nav />
      <Routes>
        <Route path="/" element={<Documents />} />
        <Route path="/ask" element={<Ask />} />
      </Routes>
    </BrowserRouter>
  )
}
