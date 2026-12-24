import { Studio } from './Studio.tsx';
import { useOpening } from './session.ts';

export function App() {
  const { opening, failed } = useOpening();
  if (opening) return <Studio demo={opening.demo} type={opening.type} />;
  return (
    <main className="opening">
      <h1 className="wordmark">Soundprint</h1>
      {failed ? (
        <div role="alert">
          <p>The poster fonts didn't load. Check your connection, then try again.</p>
          <button type="button" className="button" onClick={() => window.location.reload()}>
            Reload
          </button>
        </div>
      ) : (
        <p role="status">Printing the demo</p>
      )}
    </main>
  );
}
