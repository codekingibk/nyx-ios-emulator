import { useSyncExternalStore } from 'react';
import { Icon } from '../render';
import { cx, pad2 } from '../lib/util';
import { musicEngine, type TrackMeta } from '../os/musicEngine';
import { AppRoot, LargeTitle, Scroll } from './shared';

function fmt(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${pad2(s % 60)}`;
}

function Cover({ color, size, radius, playing }: { color: string; size: number; radius: number; playing?: boolean }) {
  return (
    <div
      className={cx('music-cover', playing && 'playing')}
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        background: `radial-gradient(120% 90% at 20% 15%, ${color} 0%, rgba(10,10,16,0) 62%), linear-gradient(160deg, ${color} 0%, #1a1a24 58%, #08080d 100%)`,
        fontSize: size * 0.42,
      }}
      aria-hidden="true"
    >
      <span className="music-cover-glyph">♫</span>
    </div>
  );
}

export default function Music() {
  const state = useSyncExternalStore(musicEngine.subscribe, musicEngine.getState, musicEngine.getState);
  const track: TrackMeta = state.tracks[state.index];
  const elapsed = state.position;

  const seek = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const fraction = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    musicEngine.seek(fraction);
  };

  const pick = (i: number) => {
    musicEngine.select(i);
    musicEngine.play(i);
  };

  return (
    <AppRoot>
      <LargeTitle title="Music" subtitle={`${state.tracks.length} tracks · synthesised live with WebAudio`} />
      <Scroll className="music-scroll">
        <div className="music-now">
          <Cover color={track.color} size={214} radius={26} playing={state.playing} />
          <div className="music-now-title">{track.title}</div>
          <div className="music-now-artist">{track.artist}</div>
          <div className="music-now-album">
            {track.album} · {track.bpm} BPM
          </div>

          <div
            className="music-progress"
            role="slider"
            tabIndex={0}
            aria-label="Seek"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(state.progress * 100)}
            onClick={seek}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') musicEngine.seek(state.progress + 0.05);
              if (e.key === 'ArrowLeft') musicEngine.seek(state.progress - 0.05);
            }}
          >
            <div className="music-progress-track">
              <div className="music-progress-fill" style={{ width: `${Math.max(0, Math.min(100, state.progress * 100))}%` }} />
            </div>
            <div className="music-progress-times">
              <span>{fmt(elapsed)}</span>
              <span>-{fmt(Math.max(0, state.duration - elapsed))}</span>
            </div>
          </div>

          <div className="music-controls">
            <button type="button" className="music-ctrl" aria-label="Previous track" onClick={() => musicEngine.prev()}>
              <Icon name="prev" size={30} />
            </button>
            <button
              type="button"
              className="music-ctrl music-play"
              aria-label={state.playing ? 'Pause' : 'Play'}
              data-testid="music-play"
              onClick={() => musicEngine.toggle()}
            >
              <Icon name={state.playing ? 'pause' : 'play'} size={30} />
            </button>
            <button type="button" className="music-ctrl" aria-label="Next track" onClick={() => musicEngine.next()}>
              <Icon name="next" size={30} />
            </button>
          </div>
          <div className="music-hint">
            {state.playing ? 'Playing — loops the 8-bar arrangement in real time' : 'Tap play to synthesise the track in your browser'}
          </div>
        </div>

        <div className="section-heading">Library</div>
        <div className="music-library">
          {state.tracks.map((t, i) => {
            const active = i === state.index;
            return (
              <button key={t.id} type="button" className={cx('music-row', active && 'active')} onClick={() => pick(i)} aria-current={active}>
                <Cover color={t.color} size={46} radius={10} playing={active && state.playing} />
                <span className="music-row-body">
                  <span className="music-row-title">{t.title}</span>
                  <span className="music-row-sub">
                    {t.artist} · {t.album}
                  </span>
                </span>
                <span className="music-row-meta">
                  {active && state.playing ? <Icon name="volume" size={16} /> : null}
                  {fmt(t.duration)}
                </span>
              </button>
            );
          })}
        </div>
        <div className="music-footnote">
          All music is original and generated on the fly from oscillators and noise — no audio files are downloaded. Volume follows Settings → Sounds &amp; Haptics and the side buttons.
        </div>
      </Scroll>
    </AppRoot>
  );
}
