using System;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Text;

// Exercise an actual 145-frame GIF at sizes above and below the cache budget.
class FrameTests {
    const BindingFlags Private = BindingFlags.Instance | BindingFlags.NonPublic;

    static void Assert(bool ok, string message) {
        if (!ok) throw new Exception(message);
    }

    static void Main(string[] args) {
        var type = Assembly.LoadFile(Path.GetFullPath(args[0])).GetType("Picture");
        var media = Path.GetFullPath(Path.Combine("extension", "media"));
        type.GetField("Library", BindingFlags.NonPublic | BindingFlags.Static).SetValue(null, media);
        string file = Convert.ToBase64String(Encoding.UTF8.GetBytes("penguin.gif")).TrimEnd('=');
        using (var image = (IDisposable)Activator.CreateInstance(
            type, Private, null, new object[] { "1." + file + ".test" }, null)) {
            int count = (int)type.GetProperty("Count", Private).GetValue(image, null);
            Assert(count == 145, "Unexpected sample frame count");
            var render = type.GetMethod("Surface", Private);
            Func<int,int,Bitmap> frame = (size, i) => (Bitmap)render.Invoke(
                image, new object[] { new Size(size,size), size, Color.Transparent, i });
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
                else Assert(scratch == 1 && cached > 0, "Large frames should reuse the cache");
            }
            Console.WriteLine("PASS. GIF playback cache and resize checks.");
        }
    }
}
