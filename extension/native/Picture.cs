using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Drawing.Drawing2D;
using System.IO;
using System.Text;
using System.Diagnostics;
using System.Collections.Generic;

// One Picture per placement. Keep resized surfaces local to each placement,
// while identical revision keys share a single decoder and playback clock.
internal sealed class Picture : IDisposable {
    internal static string Library;
    private static string Resolve(string key){
        string[] v=key.Split('.');
        if(v.Length!=3 || (v[0]!="0" && v[0]!="1") || v[2].Length<1 || v[2].Length>42 ||
            v[1].Length>1500)throw new InvalidDataException();
        string raw=v[1].Replace('-','+').Replace('_','/');
        raw=raw.PadRight((raw.Length+3)/4*4,'=');
        string name=new UTF8Encoding(false,true).GetString(Convert.FromBase64String(raw));
        if(name.Length<4||name.IndexOfAny(Path.GetInvalidFileNameChars())>=0||Path.GetFileName(name)!=name)
            throw new InvalidDataException();
        if(v[0]=="0" && name!="penguin.gif" && name!="whale.png")throw new InvalidDataException();
        if(Array.IndexOf(new[]{".png",".apng",".jpg",".jpeg",".gif"},Path.GetExtension(name).ToLowerInvariant())<0)
            throw new InvalidDataException();
        var folder=v[0]=="1"?Library:Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"media");
        return Path.Combine(folder,name);
    }
    internal static bool Valid(string key){
        if(key=="off")return true;
        try{Resolve(key);return true;}catch{return false;}
    }
    internal readonly string Key;
    // Only the UI thread constructs and releases pictures. Input only calls Valid.
    private static readonly Dictionary<string, StickerFrames> sources =
        new Dictionary<string, StickerFrames>(StringComparer.Ordinal);
    private StickerFrames source;
    private Size lastSize;
    private Color lastColor;
    private int lastLimit;
    private const int SurfaceBudget = 9000000;
    private readonly Bitmap[] surfaces;
    private int surfaceCount, maxSurfaces;
    private Bitmap scratch;
    private int scratchIndex = -1;

    internal Picture(string key) {
        Key = key;
        if (!sources.TryGetValue(key, out source)) {
            source = new StickerFrames(Resolve(key));
            sources.Add(key, source);
        }
        source.Users++;
        surfaces = new Bitmap[source.Count];
    }

    internal int Count { get { return source.Count; } }
    internal double Duration { get { return source.Duration; } }
    internal int Frame(out int untilNext) { return source.Frame(out untilNext); }

    internal Size Fit(int limit) {
        // Preserve the original aspect ratio even after decoding to a smaller frame.
        double scale = limit / (double)Math.Max(source.Width, source.Height);
        return new Size(Math.Max(1, (int)Math.Round(source.Width * scale)),
                        Math.Max(1, (int)Math.Round(source.Height * scale)));
    }

    private void Render(Bitmap target, int limit, Color background, int frame) {
        var original = source[frame];
        var dimensions = Fit(limit);
        var bounds = new Rectangle((target.Width - dimensions.Width) / 2,
                                   (target.Height - dimensions.Height) / 2,
                                   dimensions.Width, dimensions.Height);
        using (var g = Graphics.FromImage(target))
        using (var attr = new ImageAttributes()) {
            g.Clear(background);
            g.CompositingMode = CompositingMode.SourceOver;
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            attr.SetWrapMode(WrapMode.TileFlipXY);
            g.DrawImage(original, bounds, 0, 0, original.Width, original.Height, GraphicsUnit.Pixel, attr);
        }
    }

    internal Bitmap Surface(Size size, int limit, Color background, int frame) {
        if (lastSize != size || lastColor != background || lastLimit != limit) {
            Clear();
            lastSize = size;
            lastLimit = limit;
            lastColor = background;
            // Reserve one reusable surface for all overflow frames of long GIFs.
            int capacity = Math.Max(1, SurfaceBudget / (size.Width * size.Height));
            maxSurfaces = surfaces.Length <= capacity ? surfaces.Length : capacity - 1;
        }
        if (surfaces[frame] != null) return surfaces[frame];
        if (scratchIndex == frame) return scratch;

        if (scratch == null) scratch = new Bitmap(size.Width, size.Height, PixelFormat.Format32bppPArgb);
        scratchIndex = -1;
        Render(scratch, limit, background, frame);
        if (surfaceCount < maxSurfaces) {
            surfaceCount++;
            surfaces[frame] = scratch;
            scratch = null;
            return surfaces[frame];
        }
        scratchIndex = frame;
        return scratch;
    }

    private void Clear() {
        if (scratch != null) scratch.Dispose();
        scratch = null;
        scratchIndex = -1;
        surfaceCount = 0;
        for (int i = 0; i < surfaces.Length; i++) {
            if (surfaces[i] == null) continue;
            surfaces[i].Dispose();
            surfaces[i] = null;
        }
    }

    public void Dispose() {
        if (source == null) return;
        Clear();
        if (--source.Users == 0) {
            sources.Remove(Key);
            source.Dispose();
        }
        source = null;
    }
}

// Local PNG, APNG, JPEG and GIF decoder. Limits are checked before frame allocation.
internal sealed class StickerFrames : IDisposable {
    internal int Users;
    internal readonly int Width,Height;
    private readonly Stopwatch time=new Stopwatch();
    private readonly List<Bitmap> frames=new List<Bitmap>();
    private readonly List<double> ends=new List<double>();
    private double duration;
    internal Bitmap this[int index] { get { return frames[index]; } }
    internal int Count {get{return frames.Count;}}
    internal double Duration {get{return duration;}}
    private static int U32(byte[] b,int i){return b[i]<<24|b[i+1]<<16|b[i+2]<<8|b[i+3];}
    private static int U16(byte[] b,int i){return b[i]<<8|b[i+1];}
    private static void Put(byte[] b,int i,int n){
        b[i]=(byte)(n>>24);b[i+1]=(byte)(n>>16);b[i+2]=(byte)(n>>8);b[i+3]=(byte)n;
    }
    private static void WriteChunk(Stream output,string kind,byte[] bytes,int start,int count){
        byte[] packet=new byte[count+12];
        Put(packet,0,count);
        Encoding.ASCII.GetBytes(kind,0,4,packet,4);
        Array.Copy(bytes,start,packet,8,count);
        uint c=0xffffffff;
        for(int i=4;i<count+8;i++){
            c^=packet[i];
            for(int j=0;j<8;j++)c=(c&1)!=0?(c>>1)^0xedb88320:c>>1;
        }
        Put(packet,count+8,unchecked((int)(~c)));
        output.Write(packet,0,packet.Length);
    }
    private static void CheckSize(int w,int h,int n){
        if(w<1||h<1||w>4096||h>4096||n<1||n>240||(n>1&&(w>1024||h>1024||(long)n*w*h>48000000)))
            throw new InvalidDataException("Sticker dimensions");
    }
    private static int OutputLimit(int n){
        // A placement renders at most 640 pixels. Retain up to 2x that for stills.
        return n==1?1280:Math.Min(480,(int)Math.Sqrt(12000000d/n));
    }
    private void SaveFrame(Image original,int n){
        double scale=Math.Min(1d,OutputLimit(n)/(double)Math.Max(Width,Height));
        int w=Math.Max(1,(int)Math.Round(Width*scale)), h=Math.Max(1,(int)Math.Round(Height*scale));
        var frame=new Bitmap(w,h,PixelFormat.Format32bppPArgb);
        // Construction owns the bitmap immediately so failed draws are released too.
        frames.Add(frame);
        using(var g=Graphics.FromImage(frame)){
            g.CompositingMode=CompositingMode.SourceCopy;
            if(w!=Width||h!=Height)g.InterpolationMode=InterpolationMode.HighQualityBilinear;
            g.DrawImage(original,new Rectangle(0,0,w,h),0,0,Width,Height,GraphicsUnit.Pixel);
        }
    }
    private static byte[] ReadFile(string path) {
        if ((File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
            throw new InvalidDataException("Invalid file");
        using (var stream = File.OpenRead(path))
        using (var reader = new BinaryReader(stream)) {
            long size = stream.Length;
            if (size < 10 || size > 8388608) throw new InvalidDataException("Invalid sticker size");
            var bytes = reader.ReadBytes((int)size);
            if (bytes.Length != size) throw new EndOfStreamException();
            return bytes;
        }
    }
    internal StickerFrames(string path) : this(ReadFile(path)) {}
    private StickerFrames(byte[] file){
        int anim=0;
        try{
            if(file.Length>32&&file[0]==137&&file[1]==80){
                for(int i=8;i<=file.Length-12;){
                    int len=U32(file,i);
                    if(len<0||len>file.Length-i-12)throw new InvalidDataException();
                    string kind=Encoding.ASCII.GetString(file,i+4,4);
                    if(kind=="IDAT")break;
                    if(kind=="acTL"){
                        if(len!=8)throw new InvalidDataException();
                        anim=U32(file,i+8);
                        if(anim<1)throw new InvalidDataException("Invalid APNG frame count");
                        break;
                    }
                    i+=12+len;
                }
            }
            if(anim>1){
                Width=U32(file,16);Height=U32(file,20);
                CheckSize(Width,Height,anim);
                ReadAnimation(file,anim);
            }else{
                using(var stream=new MemoryStream(file))
                using(var im=Image.FromStream(stream,false,false)){
                    Width=im.Width;Height=im.Height;
                    bool gif=im.RawFormat.Guid==ImageFormat.Gif.Guid;
                    int n=gif?im.GetFrameCount(FrameDimension.Time):1;
                    CheckSize(Width,Height,n);
                    byte[] delays=null;
                    if(n>1)try{delays=im.GetPropertyItem(0x5100).Value;}catch(ArgumentException){}
                    for(int i=0;i<n;i++){
                        if(n>1)im.SelectActiveFrame(FrameDimension.Time,i);
                        SaveFrame(im,n);
                        int d=delays!=null&&delays.Length>=4*(i+1)?BitConverter.ToInt32(delays,i*4):10;
                        duration+=d<2?100d:d*10d;ends.Add(duration);
                    }
                }
            }
            time.Start();
        }catch{Dispose();throw;}
    }
    private void ReadAnimation(byte[] file,int count){
        if(Width<1||Height<1||Width>1024||Height>1024||file[25]!=6||file[24]!=8)
            throw new InvalidDataException("Expected a transparent 8-bit RGBA sticker");
        byte[] header=new byte[13];Array.Copy(file,16,header,0,13);
        var area=Rectangle.Empty;
        int clear=0,blend=0;
        double wait=0;
        using(var canvas=new Bitmap(Width,Height,PixelFormat.Format32bppPArgb))
        using(var stream=new MemoryStream()){
            for(int i=8;i+12<=file.Length;){
                int length=U32(file,i),p=i+8;
                if(length<0||length>file.Length-i-12)throw new InvalidDataException();
                string kind=Encoding.ASCII.GetString(file,i+4,4);
                if((kind=="fcTL"||kind=="IEND")&&!area.IsEmpty){
                    WriteChunk(stream,"IEND",file,0,0);
                    stream.Position=0;
                    using(var prev=clear==2?canvas.Clone(area,PixelFormat.Format32bppPArgb):null){
                        using(var part=Image.FromStream(stream))
                        using(var g=Graphics.FromImage(canvas)){
                            g.CompositingMode=blend==0?CompositingMode.SourceCopy:CompositingMode.SourceOver;
                            g.DrawImageUnscaled(part,area.X,area.Y);
                        }
                        SaveFrame(canvas,count);
                        duration+=wait;ends.Add(duration);
                        if(clear!=0)using(var g=Graphics.FromImage(canvas)){
                            g.CompositingMode=CompositingMode.SourceCopy;
                            if(clear==1)g.FillRectangle(Brushes.Transparent,area);
                            else g.DrawImageUnscaled(prev,area.X,area.Y);
                        }
                    }
                }
                if(kind=="IEND")break;
                if(kind=="fcTL"){
                    if(length!=26||frames.Count>=count)throw new InvalidDataException();
                    area=new Rectangle(U32(file,p+12),U32(file,p+16),U32(file,p+4),U32(file,p+8));
                    if(area.Width<=0||area.Height<=0||area.Width>Width||area.Height>Height||
                       area.X<0||area.Y<0||area.X>Width-area.Width||area.Y>Height-area.Height)
                        throw new InvalidDataException("Bad frame rectangle");
                    int den=U16(file,p+22);
                    wait=1000d*U16(file,p+20)/(den==0?100:den);
                    wait=Math.Max(10,wait);clear=file[p+24];blend=file[p+25];
                    if(clear>2||blend>1)throw new InvalidDataException("Invalid APNG disposal or blend operation");
                    stream.SetLength(0);stream.Position=0;
                    stream.Write(file,0,8);
                    Put(header,0,area.Width);Put(header,4,area.Height);
                    WriteChunk(stream,"IHDR",header,0,13);
                }else if(kind=="fdAT"){
                    if(length<4||area.IsEmpty)throw new InvalidDataException();
                    WriteChunk(stream,"IDAT",file,p+4,length-4);
                }else if(kind=="IDAT"&&!area.IsEmpty)WriteChunk(stream,"IDAT",file,p,length);
                i+=length+12;
            }
        }
        if(frames.Count!=count||duration<=0)throw new InvalidDataException("Incomplete APNG");
    }
    internal int Frame(out int untilNext){
        return FrameAt(time.Elapsed.TotalMilliseconds, out untilNext);
    }
    internal int FrameAt(double elapsed, out int untilNext){
        if(frames.Count==1){untilNext=115;return 0;}
        // Repeat playback of the entire original sticker. No interpolated poses.
        double position=elapsed%duration;
        int index=ends.BinarySearch(position);
        index=index<0?~index:Math.Min(index+1,ends.Count-1);
        untilNext=Math.Max(1,(int)Math.Ceiling(ends[index]-position));
        return index;
    }
    public void Dispose() {
        foreach (var frame in frames) frame.Dispose();
        frames.Clear();
        time.Stop();
    }
}
