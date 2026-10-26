export default function App() {
  return (
    <div className="min-h-screen bg-white text-gray-900">
      <header className="flex items-center justify-between border-b border-gray-200 px-4 py-3">
        <div>
          <h1 className="text-lg font-semibold">Jabeda</h1>
          <p className="text-xs text-gray-500">The journal of every job you applied to</p>
        </div>
        <button className="rounded-md bg-gray-900 px-3 py-1.5 text-sm text-white hover:bg-gray-700">
          Sign in
        </button>
      </header>

      <main className="flex flex-col items-center justify-center px-4 py-16 text-center">
        <p className="text-sm font-medium">No jobs saved yet</p>
        <p className="mt-1 text-xs text-gray-500">
          Open a job page and click save to add your first one.
        </p>
      </main>
    </div>
  );
}