using System;
using System.Diagnostics;
using System.Drawing;
using System.Threading;
using System.Windows.Forms;

// Exercise the same managed window creation and worker code as the shipped
// overlay. Neither window is shown. No live editor or UIA provider is required.
internal static class IsolationTests {
    static void Check(bool condition, string reason) {
        if (!condition) throw new Exception(reason);
    }

    [STAThread]
    static void Main() {
        Check(LayoutReader.NextInterval(false, false, false) == 480, "Stable layout should back off");
        Check(LayoutReader.NextInterval(false, false, true) == 240, "Center must track the picker");
        Check(LayoutReader.NextInterval(false, true, false) == 90, "Layout change needs a fast follow-up");
        Check(LayoutReader.NextInterval(true, true, false) == 800, "Empty bounds should back off");
        using (var target = new Form())
        using (var popup = new PictureWindow(target.Handle)) {
            Check(popup.Target == target.Handle, "Tracking target lost");
            Check(Win.GetWindow(popup.Handle, 4) == IntPtr.Zero, "Popup has a Win32 owner");
            int mask = Win.GetWindowLong(popup.Handle, -20);
            int flags = Win.TRANSPARENT | Win.NOACTIVATE | Win.TOOLWINDOW | Win.LAYERED;
            Check((mask & flags) == flags && (mask & 8) == 0, "Unexpected popup flags");
        }

        var bounds = new Rectangle(10,10,960,540);
        var first = new IntPtr(1);
        var second = new IntPtr(2);
        var entered = new ManualResetEvent(false);
        var release = new ManualResetEvent(false);
        var completed = new ManualResetEvent(false);
        int calls = 0;
        long time = 0;
        int ui = Thread.CurrentThread.ManagedThreadId;
        bool worker = false;
        var reader = new LayoutReader(delegate(LayoutReader.Request request) {
            worker = Thread.CurrentThread.ManagedThreadId != ui &&
                Thread.CurrentThread.GetApartmentState() == ApartmentState.MTA;
            if (Interlocked.Increment(ref calls) == 1) {
                entered.Set();
                release.WaitOne(4000);
                completed.Set();
            }
            return new LayoutReader.Result { Editor = request.Window };
        }, () => Interlocked.Read(ref time));
        try {
            bool expired;
            Check(reader.Poll(first,bounds,true,true,true,true,out expired) == null, "Blocking initial read");
            Check(entered.WaitOne(2000) && worker, "Layout must run on a separate MTA thread");
            var timer = Stopwatch.StartNew();
            for (int i = 0; i < 1000; i++) {
                Check(reader.Poll(first,bounds,true,true,true,true,out expired) == null && !expired,
                    "Unexpected layout while worker is blocked");
            }
            Check(calls == 1 && timer.ElapsedMilliseconds < 1000, "UI blocked or work queued");
            Interlocked.Exchange(ref time, 6001);
            Check(reader.Poll(first,bounds,true,true,true,true,out expired) == null && expired,
                "Missing layout timeout");
            reader.Invalidate();
            release.Set();
            Check(completed.WaitOne(1500), "Worker failed to return");
            LayoutReader.Result result = null;
            for (int i = 0; i < 250 && result == null; i++) {
                Thread.Sleep(5);
                result = reader.Poll(second,bounds,true,true,true,true,out expired);
            }
            Check(result != null && result.Source.Target == second && result.Source.Session == 1,
                "Old window geometry leaked into another view");
            Check(calls == 2, "Expected one request per active view");
            Check(reader.Poll(second,bounds,true,true,false,true,out expired) == null,
                "A center image could survive opening an editor");
        } finally {
            release.Set();
            reader.Dispose();
        }
        Console.WriteLine("PASS. Ownerless popup, MTA isolation, 1000 nonblocking polls, timeout and focus change.");
    }
}
