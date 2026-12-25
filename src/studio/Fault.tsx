import { Component, type ReactNode, useEffect, useRef } from 'react';
import { forgetLast } from './start.ts';

/** What is shown when the studio itself breaks. The documents are not part of that, and it says so. */
export function Fault() {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  const startAnew = () => {
    forgetLast();
    window.location.replace(window.location.pathname);
  };
  return (
    <main className="fault">
      <h1 ref={title} tabIndex={-1}>
        Soundprint has stopped
      </h1>
      <p role="alert">
        Something went wrong in the page. What was kept in this browser is still there. If the page
        stops again, begin with a new sheet and open the others from Documents.
      </p>
      <div className="fault-ways">
        <button
          type="button"
          className="button button-solid"
          onClick={() => window.location.reload()}
        >
          Load the page again
        </button>
        <button type="button" className="button" onClick={startAnew}>
          Begin with a new sheet
        </button>
      </div>
    </main>
  );
}

export class FaultGuard extends Component<{ children: ReactNode }, { broken: boolean }> {
  override state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  override render() {
    return this.state.broken ? <Fault /> : this.props.children;
  }
}
