using System;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Text;

// Pure decoder, cache and input protocol tests. No window or helper process is started.
class FrameTests {
    const BindingFlags Private = BindingFlags.Instance | BindingFlags.NonPublic;
    const BindingFlags Static = BindingFlags.Static | BindingFlags.NonPublic;

    static void Assert(bool ok, string message) {
        if (!ok) throw new Exception(message);
    }

    static void CheckProtocol(Assembly asm, string key) {
        var method = asm.GetType("Companion+Options").GetMethod("Parse", Static);
        Func<string, object> parse = line => method.Invoke(null, new object[] { line });
        string input = "show " + key + " off 170 218 255 1.25 0 3 F5FBFF 1 0 0 off 128 127 1 1 explorer";
        var options = parse(input);
        Assert(options != null, "Valid packet rejected");
        Assert((string)options.GetType().GetField("corner", Private).GetValue(options) == key, "Wrong key");
        Assert((int)options.GetType().GetField("leftAlpha", Private).GetValue(options) == 127, "Wrong opacity");
        Assert((double)options.GetType().GetField("zoom", Private).GetValue(options) == 1.25, "Wrong zoom");
        Assert(parse(input + " extra") == null, "Extra field accepted");
        Assert(parse("show") == null, "Incomplete packet accepted");
        var invalid = new string[] {
            "hide", "bad", "bad", "321", "99", "256", "NaN", "-1", "7", "12345Z",
            "yes", "2", "bad", "bad", "71", "24", "2", "-1", "editor"
        };
        for (int i = 0; i < invalid.Length; i++) {
            var fields = input.Split(' ');
            fields[i] = invalid[i];
            Assert(parse(String.Join(" ", fields)) == null, "Invalid field accepted at " + i);
        }
    }

    static void CheckPngAnimation(Assembly asm) {
        // Single-pixel APNG. Red, green (restore previous), transparent over red
        // (clear to background), then transparent. Delays are 100, 200, 300 and 400 ms.
        byte[] bytes = Convert.FromBase64String(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACGFjVEwAAAAEAAAAAHzNZtAAAAAaZmNUTAAAAAAA" +
            "AAABAAAAAQAAAAAAAAAAAAEACgAAWn8w0AAAAA1JREFUeJxj+M/A8B8ABQAB/4mZPR0AAAAaZmNUTAAAAAEAAAAB" +
            "AAAAAQAAAAAAAAAAAAIACgIAtJrCVgAAABFmZEFUAAAAAnicY2D4z/AfAAQBAf9i5+mcAAAAGmZjVEwAAAADAAAA" +
            "AQAAAAEAAAAAAAAAAAADAAoBAThGW1oAAAAPZmRBVAAAAAR4nGNgAAIAAAUAARPCw0AAAAAaZmNUTAAAAAUAAAAB" +
            "AAAAAQAAAAAAAAAAAAQACgABfrfEcQAAAA9mZEFUAAAABnicY2AAAgAABQAB//ld3wAAAABJRU5ErkJggg==");
        var type = asm.GetType("StickerFrames");
        using (var frames = (IDisposable)Activator.CreateInstance(type, Private, null, new object[] { bytes }, null)) {
            var lookup = type.GetMethod("FrameAt", Private);
            var item = type.GetProperty("Item", Private);
            int[] times = { 0, 99, 100, 300, 600, 999, 1000, 1300 };
            int[] indices = { 0, 0, 1, 2, 3, 3, 0, 2 };
            int[] delays = { 100, 1, 200, 300, 400, 1, 100, 300 };
            Color[] expected = { Color.Red, Color.Lime, Color.Red, Color.FromArgb(0, 0, 0, 0) };
            for (int i = 0; i < times.Length; i++) {
                var args = new object[] { (double)times[i], 0 };
                int frame = (int)lookup.Invoke(frames, args);
                Assert(frame == indices[i] && (int)args[1] == delays[i], "Incorrect APNG timing");
                var bmp = (Bitmap)item.GetValue(frames, new object[] { frame });
                Assert(bmp.GetPixel(0, 0).ToArgb() == expected[frame].ToArgb(), "Bad APNG composition");
            }
        }
    }

    static void CheckGif(Type type, string key) {
        var source = type.GetField("source", Private);
        var pool = (System.Collections.IDictionary)type.GetField("sources", Static).GetValue(null);
        Func<IDisposable> open = () => (IDisposable)Activator.CreateInstance(type, Private, null, new object[] { key }, null);
        using (var image = open()) {
            int count = (int)type.GetProperty("Count", Private).GetValue(image, null);
            Assert(count == 145, "Unexpected sample frame count");
            var render = type.GetMethod("Surface", Private);
            Func<int,int,Bitmap> frame = (size, i) => (Bitmap)render.Invoke(
                image, new object[] { new Size(size,size), size, Color.Transparent, i });
            using (var second = open()) {
                Assert(Object.ReferenceEquals(source.GetValue(image), source.GetValue(second)), "Duplicate decoding");
                Assert(pool.Count == 1, "Unexpected decoder count");
                var independent = render.Invoke(second, new object[] { new Size(170,170), 170, Color.Transparent, 0 });
                Assert(!Object.ReferenceEquals(frame(170,0), independent), "Placements share a surface");
                second.Dispose();
            }
            Assert(pool.Count == 1, "Releasing a second view evicted a live decoder");
            // No Draw call. This checks only the ownership transitions of an offscreen layer.
            var layerType = type.Assembly.GetType("Layer");
            using (var layer = (IDisposable)Activator.CreateInstance(layerType, true)) {
                var use = layerType.GetMethod("Use", Private);
                var selected = layerType.GetProperty("Key", Private);
                use.Invoke(layer, new object[] { key, false });
                Assert((string)selected.GetValue(layer, null) == "off", "Hidden pane decoded a sticker");
                use.Invoke(layer, new object[] { key, true });
                Assert((string)selected.GetValue(layer, null) == key, "Visible layer failed to decode");
                var art = layerType.GetField("art", Private);
                var warm = art.GetValue(layer);
                use.Invoke(layer, new object[] { key, false });
                Assert((string)selected.GetValue(layer, null) == "off", "Hidden layer could draw");
                Assert(Object.ReferenceEquals(warm, art.GetValue(layer)), "Dropped a warm decoder");
                for (int round = 0; round < 100; round++) {
                    use.Invoke(layer, new object[] { "off", true });
                    Assert((string)selected.GetValue(layer, null) == "off", "Center still drawable with a tab");
                    use.Invoke(layer, new object[] { key, true });
                    Assert(Object.ReferenceEquals(warm, art.GetValue(layer)), "Repeated decoding on tab change");
                }
                use.Invoke(layer, new object[] { "off", false });
                System.Threading.Thread.Sleep(1450);
                use.Invoke(layer, new object[] { "off", false });
                Assert(art.GetValue(layer) == null, "Idle layer retained a decoder");
            }
            foreach (int size in new[] { 170, 320, 170 }) {
                var first = frame(size,0);
                for (int i = 1; i < count; i++) {
                    var current = frame(size,i);
                    Assert(current.Width == size && current.Height == size, "Bad dimensions");
                }
                Assert(Object.ReferenceEquals(first,frame(size,0)), "First frame was evicted");
                int cached = (int)type.GetField("surfaceCount", Private).GetValue(image);
                int scratch = type.GetField("scratch", Private).GetValue(image) == null ? 0 : 1;
                Assert((cached + scratch)*size*size <= 9000000, "Exceeded surface cache budget");
                if (size == 170) Assert(cached == count, "Small frames should fit");
                else {
                    Assert(scratch == 1 && cached > 0, "Large frames should reuse the cache");
                    var overflow = frame(size, count - 1);
                    Assert(Object.ReferenceEquals(overflow, frame(size, count - 2)), "Overflow bitmap churn");
                    Assert(Object.ReferenceEquals(overflow, frame(size, count - 2)), "Repeat redraw churn");
                }
            }
        }
        Assert(pool.Count == 0, "Unused decoder was retained");
    }

    static void Main(string[] args) {
        var asm = Assembly.LoadFile(Path.GetFullPath(args[0]));
        var type = asm.GetType("Picture");
        var media = Path.GetFullPath(Path.Combine("extension", "media"));
        type.GetField("Library", Static).SetValue(null, media);
        string file = Convert.ToBase64String(Encoding.UTF8.GetBytes("penguin.gif")).TrimEnd('=');
        string key = "1." + file + ".test";
        CheckProtocol(asm, key);
        CheckPngAnimation(asm);
        CheckGif(type, key);
        Console.WriteLine("PASS. Overlay protocol, APNG composition and timing, GIF cache sharing and resize.");
    }
}
