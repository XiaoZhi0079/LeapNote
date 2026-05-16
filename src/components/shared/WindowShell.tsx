import { closeCurrentWindow, minimizeCurrentWindow, startDraggingCurrentWindow } from '../../app/windowBridge';

export const WindowShell = ({
  title,
  children,
  className = ''
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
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
      <h1 data-tauri-drag-region>{title}</h1>
      <div className="window-dots">
        <button className="dot dot-yellow" type="button" aria-label="最小化" onClick={() => void minimizeCurrentWindow()} />
        <span className="dot dot-green" aria-hidden="true" />
        <button className="dot dot-red" type="button" aria-label="关闭窗口" onClick={() => void closeCurrentWindow()} />
      </div>
    </header>
    {children}
  </section>
);
