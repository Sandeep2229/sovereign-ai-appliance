"""
Standalone entry point for the compiled backend executable.

Note: we import the FastAPI app object directly and pass it to uvicorn.run,
rather than using the string form "app.main:app". PyInstaller performs static
analysis of actual import statements to decide what code to bundle -- a
string passed to uvicorn at runtime is invisible to that analysis, so the
string form silently produced a broken executable missing our entire app
package. Importing directly makes the dependency visible and bundles it
correctly.
"""
import uvicorn
from app.main import app

if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=8080)
