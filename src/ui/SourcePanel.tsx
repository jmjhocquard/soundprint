import { useEffect, useRef } from 'react';
import { formatChannels, formatDuration, shorten } from '../poster/figures.ts';
import type { Activity, Source } from './session.ts';

interface Props {
  source: Source;
  activity: Activity;
  onFile: (file: File) => void;
  onCancel: () => void;
  onDemo: () => void;
}

export function SourcePanel({ source, activity, onFile, onCancel, onDemo }: Props) {
  const picker = useRef<HTMLInputElement>(null);
  const chooser = useRef<HTMLButtonElement>(null);
  const problem = useRef<HTMLParagraphElement>(null);
  const { analysis, kind, name } = source;
  const reading = activity.state === 'reading';

  // A file can be dropped while the panel is scrolled away, so bring its error into view.
  useEffect(() => {
    if (activity.state === 'failed') problem.current?.scrollIntoView({ block: 'nearest' });
  }, [activity]);

  // Cancel and Use demo disappear when pressed, so focus moves to the button that stays.
  const leave = (action: () => void) => () => {
    chooser.current?.focus();
    action();
  };

  return (
    <div className="group">
      <div className="group-head">
        <span className="label">Source</span>
        {!reading && (
          <span className="value">
            {formatDuration(analysis.duration)}, {formatChannels(analysis.channels).toLowerCase()}
          </span>
        )}
      </div>
      <p className="help" role="status" title={reading ? undefined : name}>
        {reading ? `Reading ${shorten(activity.name, 24)}` : shorten(name, 32)}
      </p>
      {reading && (
        <progress
          className="progress"
          aria-label="Reading file"
          value={activity.progress > 0 ? activity.progress : undefined}
        />
      )}
      <div className="button-row">
        <button
          ref={chooser}
          type="button"
          className="button"
          onClick={() => picker.current?.click()}
        >
          Choose audio
        </button>
        {reading && (
          <button type="button" className="button" onClick={leave(onCancel)}>
            Cancel
          </button>
        )}
        {!reading && kind === 'file' && (
          <button type="button" className="button" onClick={leave(onDemo)}>
            Use demo
          </button>
        )}
      </div>
      <input
        ref={picker}
        type="file"
        accept="audio/*,.wav,.mp3,.flac,.ogg,.opus,.m4a,.aac"
        aria-label="Audio file"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Clear the field so choosing the same file again still fires.
          event.target.value = '';
          if (file) onFile(file);
        }}
      />
      {activity.state === 'failed' && (
        <p className="error" role="alert" ref={problem}>
          {activity.message} The poster is unchanged.
        </p>
      )}
      {analysis.peak === 0 && !reading && (
        <p className="help">This file is silent, so the poster has no sound marks.</p>
      )}
      <p className="help">Drop a file anywhere. It stays on this device.</p>
    </div>
  );
}
