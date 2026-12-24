import { Input } from '@base-ui/react/input';
import { Slider } from '@base-ui/react/slider';
import { useId } from 'react';
import { PNG_SIZES, type PngSize } from '../export/png.ts';
import type { Composition } from '../poster/model.ts';
import {
  DETAIL_MAX,
  type LayoutId,
  PALETTES,
  type PosterSettings,
  SHAPES,
  sliceCount,
  TITLE_MAX,
} from '../poster/options.ts';
import { Choice } from './Choice.tsx';
import { PosterSvg } from './PosterSvg.tsx';

interface Props {
  settings: PosterSettings;
  thumbnails: readonly { id: LayoutId; name: string; poster: Composition }[];
  pngSize: PngSize;
  usesSystemFont: boolean;
  onChange: (patch: Partial<PosterSettings>) => void;
  onPngSize: (size: PngSize) => void;
}

const PNG_OPTIONS = PNG_SIZES.map((id) => ({ id, name: `${id} px` }));

export function Controls(props: Props) {
  const { settings, thumbnails, pngSize, usesSystemFont, onChange, onPngSize } = props;
  const titleId = useId();
  const noteId = useId();
  const slices = `${sliceCount(settings)} slices`;

  return (
    <>
      <div className="group">
        <label className="label" htmlFor={titleId}>
          Title
        </label>
        <Input
          id={titleId}
          className="title-input"
          value={settings.title}
          maxLength={TITLE_MAX}
          autoComplete="off"
          spellCheck={false}
          aria-describedby={usesSystemFont ? noteId : undefined}
          onValueChange={(title) => onChange({ title })}
        />
        {usesSystemFont && (
          <p className="help" id={noteId}>
            Some characters aren't in the poster fonts. They print in a system font and stay live
            text in the SVG.
          </p>
        )}
      </div>

      <Choice
        label="Layout"
        value={settings.layout}
        options={thumbnails}
        onChange={(layout) => onChange({ layout })}
        className="layouts"
      >
        {({ id, name }) => {
          const thumbnail = thumbnails.find((item) => item.id === id);
          return (
            <>
              {thumbnail && <PosterSvg poster={thumbnail.poster} decorative />}
              <span className="option-name">{name}</span>
            </>
          );
        }}
      </Choice>

      <Choice
        label="Palette"
        readout={PALETTES.find(({ id }) => id === settings.palette)?.name}
        value={settings.palette}
        options={PALETTES}
        onChange={(palette) => onChange({ palette })}
        className="palettes"
      >
        {({ id }) => {
          const palette = PALETTES.find((item) => item.id === id);
          return (
            palette && (
              <svg viewBox="0 0 36 36" aria-hidden="true">
                <path fill={palette.paper} d="M0 0h36v36H0z" />
                <path fill={palette.ink} d="M10 0h26v24H10z" />
                <path fill={palette.accent} d="M10 0h11v13H10z" />
              </svg>
            )
          );
        }}
      </Choice>

      <Choice
        label="Shape"
        value={settings.shape}
        options={SHAPES}
        onChange={(shape) => onChange({ shape })}
        className="shapes"
      >
        {({ id, name }) => {
          const shape = SHAPES.find((item) => item.id === id);
          return (
            <>
              {shape && (
                <span className="shape-box">
                  <span
                    className="shape-outline"
                    style={{ width: shape.width / 107, height: shape.height / 107 }}
                  />
                </span>
              )}
              <span className="option-name">{name}</span>
            </>
          );
        }}
      </Choice>

      <Slider.Root
        className="group"
        value={settings.detail}
        min={0}
        max={DETAIL_MAX}
        step={1}
        thumbAlignment="edge"
        onValueChange={(detail) => onChange({ detail })}
      >
        <div className="group-head">
          <Slider.Label className="label">Detail</Slider.Label>
          <span className="value">{slices}</span>
        </div>
        <Slider.Control className="slider">
          <Slider.Track className="slider-track">
            <Slider.Indicator className="slider-fill" />
            <Slider.Thumb className="slider-thumb" getAriaValueText={() => slices} />
          </Slider.Track>
        </Slider.Control>
      </Slider.Root>

      <Choice
        label="PNG size"
        value={pngSize}
        options={PNG_OPTIONS}
        onChange={onPngSize}
        className="sizes"
      >
        {({ id }) => id}
      </Choice>
    </>
  );
}
