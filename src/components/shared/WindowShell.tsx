import { closeCurrentWindow, minimizeCurrentWindow, startDraggingCurrentWindow } from '../../app/windowBridge';

export const WindowShell = ({
  title,
  children,
  className = '',
  onBeforeClose
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
  onBeforeClose?: () => Promise<void>;
}) => (
  <section className={`window-shell ${className}`}>
    <header
      className="window-titlebar"
      data-tauri-drag-region
      onMouseDown={(event) => {
        if ((event.target as HTMLElement).closest('button')) return;
        void startDraggingCurrentWindow();
      }}
    >
      <span />
      {title ? <h1 data-tauri-drag-region>{title}</h1> : <span data-tauri-drag-region aria-hidden="true" />}
      <div className="window-dots">
        <button className="dot dot-yellow" type="button" aria-label="最小化" onClick={() => void minimizeCurrentWindow()} />
        <button
          className="dot dot-red"
          type="button"
          aria-label="关闭窗口"
          onClick={() =>
            void Promise.resolve(onBeforeClose?.())
              .then(() => closeCurrentWindow())
              .catch(() => undefined)
          }
        />
      </div>
    </header>
    {children}
  </section>
);
