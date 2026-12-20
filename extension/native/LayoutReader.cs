using System;
using System.Diagnostics;
using System.Drawing;
using System.Threading;

// The overlay's message loop must never wait for Chromium to respond to UIA.
// A single MTA worker owns all AutomationElement references. Only value
// snapshots cross threads. A slow probe never builds up a queue of requests.
internal sealed class LayoutReader : IDisposable {
    internal sealed class Request {
        internal IntPtr Target;
        internal Rectangle Window;
        internal bool Editor, Explorer, Center, Buttons;
        internal int Session;
        internal long Started;

        internal bool Matches(Request other) {
            return other != null && Session == other.Session && Target == other.Target &&
                Window.Size == other.Window.Size && Editor == other.Editor && Explorer == other.Explorer &&
                Center == other.Center && Buttons == other.Buttons;
        }
    }

    internal sealed class Result {
        internal Request Source;
        internal Rectangle Editor, Explorer;
        internal int ButtonY = -1;
        internal bool Picker;
        internal long Completed;
        internal int Interval;
    }

    private readonly AutoResetEvent ready = new AutoResetEvent(false);
    private readonly Func<long> clock;
    private readonly Func<Request, Result> probe;
    private volatile Request pending;
    private volatile Result latest;
    private volatile bool stopping;
    private int session;
    private const int MaxAge = 1600, Timeout = 6000;

    // Keep the fast follow-up only while the layout is changing.
    internal static int NextInterval(bool empty, bool changed, bool interactive) {
        return empty ? 800 : changed ? 90 : interactive ? 240 : 480;
    }

    internal LayoutReader() : this(null, null) {}
    internal LayoutReader(Func<Request, Result> probe, Func<long> clock) {
        var timer = Stopwatch.StartNew();
        this.clock = clock ?? (() => timer.ElapsedMilliseconds);
        this.probe = probe ?? Measure;
        var thread = new Thread(Run) { IsBackground = true, Name = "Sticker layout" };
        thread.SetApartmentState(ApartmentState.MTA);
        thread.Start();
    }

    // Called only by the drawing thread. Never enqueue a second probe.
    internal Result Poll(IntPtr target, Rectangle bounds, bool editor, bool explorer, bool center,
                         bool buttons, out bool timedOut) {
        var now = clock();
        var active = pending;
        timedOut = active != null && now - active.Started >= Timeout;
        if (stopping || timedOut) return null;
        var result = latest;
        var last = result == null ? null : result.Source;
        bool valid = last != null && last.Session == session && last.Target == target &&
            last.Window.Size == bounds.Size && last.Editor == editor && last.Explorer == explorer &&
            last.Center == center && last.Buttons == buttons && now - last.Started < MaxAge;
        if (active == null && (!valid || now - result.Completed >= result.Interval ||
                               bounds.Location != result.Source.Window.Location)) {
            pending = new Request { Target = target, Window = bounds, Editor = editor, Explorer = explorer,
                Center = center, Buttons = buttons, Session = session, Started = now };
            ready.Set();
        }
        return valid ? result : null;
    }

    internal void Invalidate() { session++; }
    public void Dispose() {
        if (stopping) return;
        stopping = true;
        try { ready.Set(); } catch (ObjectDisposedException) { }
        // No Join: an accessibility provider may be blocked when Code exits.
    }

    private void Run() {
        try {
            for (;;) {
                ready.WaitOne();
                if (stopping) break;
                var request = pending;
                if (request == null) continue;
                Result next;
                try { next = probe(request); }
                catch { next = null; }
                if (next == null) next = new Result();
                next.Source = request;
                next.Completed = clock();
                var prior = latest;
                bool changed = prior == null || !request.Matches(prior.Source) ||
                    next.Editor.Size != prior.Editor.Size || next.Explorer.Size != prior.Explorer.Size;
                next.Interval = NextInterval(next.Editor.IsEmpty && next.Explorer.IsEmpty,
                    changed, request.Center);
                latest = next;
                pending = null;
            }
        } finally { ready.Dispose(); }
    }

    // Worker-only state. The UI never touches UI Automation objects.
    private int lastSession = -1;

    private Result Measure(Request request) {
        var target = request.Target;
        if (lastSession != request.Session) {
            lastSession = request.Session;
            EditorBox.Clear();
            ExplorerBox.Clear();
        }
        if (Win.GetForegroundWindow() != target) return null;
        var result = new Result();
        if (request.Editor) result.Editor = Rectangle.Intersect(EditorBox.Read(target), request.Window);
        else EditorBox.Clear();
        if (request.Explorer) result.Explorer = Rectangle.Intersect(ExplorerBox.Read(target), request.Window);
        else ExplorerBox.Clear();
        if (Win.GetForegroundWindow() != target) return null;
        if (request.Center && !result.Editor.IsEmpty) {
            if (request.Buttons) result.ButtonY = EditorBox.FirstActionTop(result.Editor);
            result.Picker = EditorBox.InPicker(target, result.Editor);
        }
        if (Win.GetForegroundWindow() != target || Win.Bounds(target) != request.Window) return null;
        return result;
    }
}
