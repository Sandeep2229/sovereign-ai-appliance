const statusEl = document.getElementById("status");

async function waitForBackend() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch("http://localhost:8080/api/health");
      if (res.ok) {
        window.location.href = "http://localhost:8080";
        return;
      }
    } catch {
      // backend not up yet, keep waiting
    }
    statusEl.textContent = `Starting Sovereign AI Appliance... (${i + 1}s)`;
    await new Promise((r) => setTimeout(r, 1000));
  }
  statusEl.textContent = "Taking longer than expected. Please check the logs.";
}

waitForBackend();
