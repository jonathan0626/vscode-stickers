// Transparent, mouse-pass-through companion for VS Code on Windows.
// Uses editor geometry. No document text or screenshots.
using System;
using System.IO;
using System.Text;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Windows.Automation;
using System.Windows.Forms;
using System.Diagnostics;
using System.Threading;
using System.Globalization;

internal static class Win {
    internal const int LAYERED=0x80000, TRANSPARENT=0x20, NOACTIVATE=0x08000000, TOOLWINDOW=0x80;
    [StructLayout(LayoutKind.Sequential)] internal struct Rect {internal int Left,Top,Right,Bottom;}
    [StructLayout(LayoutKind.Sequential,Pack=1)] internal struct Blend {internal byte Op, Flags, Alpha, Mode;}
    [DllImport("user32.dll")] internal static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] internal static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] internal static extern bool IsWindow(IntPtr h);
    [DllImport("user32.dll")] internal static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] internal static extern uint GetWindowThreadProcessId(IntPtr h,out int pid);
    [DllImport("user32.dll")] internal static extern bool GetWindowRect(IntPtr h,out Rect r);
    [DllImport("user32.dll")] internal static extern uint GetDpiForWindow(IntPtr h);
    [DllImport("user32.dll")] internal static extern bool SetProcessDpiAwarenessContext(IntPtr c);
    [DllImport("user32.dll")] internal static extern bool SetProcessDPIAware();
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] internal static extern int GetClassName(IntPtr hwnd,StringBuilder name,int len);
    [DllImport("user32.dll")] internal static extern IntPtr GetDC(IntPtr hwnd);
    [DllImport("user32.dll")] internal static extern int ReleaseDC(IntPtr hwnd,IntPtr dc);
    [DllImport("gdi32.dll")] internal static extern IntPtr CreateCompatibleDC(IntPtr dc);
    [DllImport("gdi32.dll")] internal static extern bool DeleteDC(IntPtr dc);
    [DllImport("gdi32.dll")] internal static extern bool DeleteObject(IntPtr o);
    [DllImport("gdi32.dll")] internal static extern IntPtr SelectObject(IntPtr dc,IntPtr o);
    [DllImport("user32.dll",SetLastError=true)] internal static extern bool UpdateLayeredWindow(IntPtr hwnd,IntPtr target,
        ref Point pos,ref Size size,IntPtr source,ref Point zero,uint key,ref Blend blend,uint flags);
    [DllImport("user32.dll")] internal static extern bool SetWindowPos(IntPtr h,IntPtr behind,int x,int y,int w,int hgt,uint flags);
    [DllImport("user32.dll")] internal static extern IntPtr GetWindow(IntPtr hwnd,uint command);
    [DllImport("user32.dll")] internal static extern int GetWindowLong(IntPtr hwnd,int index);
    [DllImport("user32.dll")] internal static extern IntPtr WindowFromPoint(Point point);
    [DllImport("user32.dll")] internal static extern IntPtr GetAncestor(IntPtr h,uint ga);
    internal static string CheckCode(IntPtr h,int expected) {
        if(h==IntPtr.Zero || !IsWindowVisible(h) || IsIconic(h))return "background";
        int pid;
        GetWindowThreadProcessId(h, out pid);
        if (expected > 0 && pid != expected) return "other-code";
        var name=new StringBuilder(128);
        GetClassName(h,name,128);
        if(!name.ToString().StartsWith("Chrome_WidgetWin_",StringComparison.Ordinal))return "not-window";
        try { using(var process=Process.GetProcessById(pid)) {
            string s=process.ProcessName;
            if(!s.Equals("Code",StringComparison.OrdinalIgnoreCase) && !s.Equals("Code - Insiders",StringComparison.OrdinalIgnoreCase))return "other-app";
            return null;
        }}catch{return "unavailable-process";}
    }
    internal static Rectangle Bounds(IntPtr hwnd){
        Rect r;
        if(!GetWindowRect(hwnd,out r)) return Rectangle.Empty;
        return Rectangle.FromLTRB(r.Left,r.Top,r.Right,r.Bottom);
    }
}

internal sealed class PictureWindow:NativeWindow,IDisposable {
    internal readonly IntPtr Target;
    private Rectangle previous;
    private int alpha;
    private Bitmap previousSurface;
    public PictureWindow(IntPtr target){
        Target=target;
        var cp=new CreateParams();
        cp.Caption="vscode-stickers";
        cp.Style=unchecked((int)0x80000000); // WS_POPUP
        cp.ExStyle=Win.LAYERED|Win.NOACTIVATE|Win.TRANSPARENT|Win.TOOLWINDOW;
        // Never assign the VS Code HWND as our owner. Windows would then
        // join the two input queues, making Code wait for this process.
        cp.Parent=IntPtr.Zero;
        CreateHandle(cp);
    }
    // A foreground window can be raised without a focus change. Place only
    // our own popup in the ordinary (non-topmost) band, without activation.
    private readonly Stopwatch stacking = new Stopwatch();
    internal void EnsureAboveTarget() {
        if (stacking.IsRunning && stacking.ElapsedMilliseconds < 200) return;
        stacking.Restart();
        if (Handle == IntPtr.Zero || Win.GetForegroundWindow() != Target) return;
        IntPtr above = Target;
        for (int i = 0; i < 12; i++) {
            above = Win.GetWindow(above, 3); // GW_HWNDPREV
            if (above == Handle) return;
            if (above == IntPtr.Zero) break;
        }
        const uint noSizeMoveActivateOrOwner = 0x0001 | 0x0002 | 0x0010 | 0x0200;
        Win.SetWindowPos(Handle, IntPtr.Zero, 0, 0, 0, 0, noSizeMoveActivateOrOwner);
    }
    protected override void WndProc(ref Message msg){
        if(msg.Msg==0x84){msg.Result=new IntPtr(-1);return;} // HTTRANSPARENT
        if(msg.Msg==0x21){msg.Result=new IntPtr(3);return;} // MA_NOACTIVATE
        base.WndProc(ref msg);
    }
    private bool Upload(Rectangle rect, Bitmap bmp, int opacity) {
        IntPtr screen = IntPtr.Zero, dc = IntPtr.Zero, hb = IntPtr.Zero, old = IntPtr.Zero;
        try {
            screen = Win.GetDC(IntPtr.Zero);
            if (screen == IntPtr.Zero) return false;
            dc = Win.CreateCompatibleDC(screen);
            if (dc == IntPtr.Zero) return false;
            hb = bmp.GetHbitmap(Color.FromArgb(0));
            old = Win.SelectObject(dc, hb);
            if (old == IntPtr.Zero) return false;
            var pt = rect.Location;
            var size = rect.Size;
            var zero = Point.Empty;
            var mix = new Win.Blend { Alpha = (byte)opacity, Mode = 1 };
            return Win.UpdateLayeredWindow(Handle, screen, ref pt, ref size, dc, ref zero, 0, ref mix, 2);
        } finally {
            // GDI+ may throw after the DC has been acquired. Release partial allocations too.
            if (old != IntPtr.Zero) Win.SelectObject(dc, old);
            if (hb != IntPtr.Zero) Win.DeleteObject(hb);
            if (dc != IntPtr.Zero) Win.DeleteDC(dc);
            if (screen != IntPtr.Zero) Win.ReleaseDC(IntPtr.Zero, screen);
        }
    }
    internal bool PaintAt(Rectangle rect,Bitmap bmp,int opacity,bool frameChanged){
        if(Handle==IntPtr.Zero)return false;
        // Long animations reuse a scratch bitmap. Its identity alone cannot detect a new frame.
        if(!frameChanged && rect.Size==previous.Size && bmp==previousSurface && opacity==alpha){
            if(rect.Location!=previous.Location &&
               !Win.SetWindowPos(Handle,IntPtr.Zero,rect.Left,rect.Top,rect.Width,rect.Height,0x0014))return false;
        }else{
            if(!Upload(rect,bmp,opacity))return false;
            previousSurface=bmp;alpha=opacity;
        }
        previous=rect;
        if (Win.GetForegroundWindow()!=Target) return false;
        if (!Win.IsWindowVisible(Handle)) {
            const uint showWithoutActivation = 0x0001 | 0x0002 | 0x0010 | 0x0040 | 0x0200;
            if (!Win.SetWindowPos(Handle, IntPtr.Zero, 0, 0, 0, 0, showWithoutActivation)) return false;
        }
        return Win.IsWindowVisible(Handle);
    }
    public void Dispose(){if(Handle!=IntPtr.Zero)DestroyHandle();}
}

internal static class EditorBox {
    private static AutomationElement cached;
    private static IntPtr owner;
    // An edit field alone does not identify a quick picker. The terminal,
    // search sidebar and webview chat inputs are edit controls as well.
    private static bool HasClass(string classes,string value){
        return (" "+classes+" ").IndexOf(" "+value+" ",StringComparison.OrdinalIgnoreCase)>=0;
    }
    internal static int FocusKind(ControlType type,Rectangle editor,System.Windows.Rect bounds){
        if(type==ControlType.MenuItem||type==ControlType.Menu||type==ControlType.MenuBar)return 1;
        if(type!=ControlType.Edit&&type!=ControlType.ComboBox&&type!=ControlType.ListItem)return -1;
        if(bounds.IsEmpty||bounds.Width<=0||bounds.Height<=0)return 0;
        if(bounds.Left>=editor.Right||bounds.Right<=editor.Left||bounds.Top>=editor.Bottom||bounds.Bottom<=editor.Top)return -1;
        return 2;
    }
    internal static int ContainerKind(string id,string cls){
        if(id=="workbench.parts.panel"||id=="workbench.parts.sidebar"||
           id=="workbench.parts.auxiliarybar"||id=="workbench.parts.activitybar"||
           HasClass(cls,"xterm")||HasClass(cls,"xterm-helper-textarea")||
           HasClass(cls,"terminal-wrapper")||HasClass(cls,"webview")||
           HasClass(cls,"auxiliarybar")||HasClass(cls,"sidebar"))return -1;
        if(id.StartsWith("quickInput",StringComparison.OrdinalIgnoreCase)||
           HasClass(cls,"quick-input-widget")||HasClass(cls,"quick-input-box")||
           HasClass(cls,"quick-input-list")||HasClass(cls,"monaco-dialog-box")||
           HasClass(cls,"monaco-menu")||HasClass(cls,"context-view"))return 1;
        return 0;
    }
    internal static bool InPicker(IntPtr hwnd,Rectangle editor){
        try{
            if(Win.GetForegroundWindow()!=hwnd)return false;
            var node=AutomationElement.FocusedElement;
            if(node==null)return false;
            var type=node.Current.ControlType;
            var bounds=node.Current.BoundingRectangle;
            int kind=FocusKind(type,editor,bounds);
            if(kind==1||kind==-1)return kind==1;
            // A normal sidebar/panel field is entirely outside the editor.
            // The Quick Input list may be wider than the editor, so test intersection.
            var walker=TreeWalker.RawViewWalker;
            for(int depth=0;node!=null&&depth<16;depth++){
                string id=node.Current.AutomationId??"";
                string cls=node.Current.ClassName??"";
                int parentKind=ContainerKind(id,cls);
                if(parentKind!=0)return parentKind==1;
                if((long)node.Current.NativeWindowHandle==hwnd.ToInt64())break;
                node=walker.GetParent(node);
            }
            // Chromium can flatten picker parents. Only fall back for a
            // visible input intersecting the empty editor, never a hidden textarea.
            return kind==2;
        }catch{return false;}
    }

    private static AutomationElement firstAction;
    private static readonly Stopwatch findAction=new Stopwatch();
    internal static void Clear(){
        cached=null;owner=IntPtr.Zero;firstAction=null;findAction.Reset();
    }
    internal static int FirstActionTop(Rectangle editor){
        if(cached==null)return -1;
        try{
            // The shortcut row usually stays alive while an editor is empty.
            // Read its current bounds directly and limit unsuccessful tree walks.
            if(firstAction==null){
                if(findAction.IsRunning && findAction.ElapsedMilliseconds<1200)return -1;
                findAction.Restart();
                firstAction=cached.FindFirst(TreeScope.Descendants,new OrCondition(
                   new PropertyCondition(AutomationElement.ClassNameProperty,"action-label watermark-entry"),
                   new PropertyCondition(AutomationElement.ClassNameProperty,"watermark-entry")));
            }
            if(firstAction!=null){
                var b=firstAction.Current.BoundingRectangle;
                if(!b.IsEmpty && b.Height>0 && b.Top>editor.Top && b.Top<editor.Bottom)
                    return (int)Math.Round(b.Top);
                firstAction=null;
            }
        }catch{firstAction=null;}
        return -1;
    }
    internal static Rectangle Read(IntPtr hwnd){
        try{
            if(owner!=hwnd || cached==null){
                Clear();
                var root=AutomationElement.FromHandle(hwnd);
                if(root==null)return Rectangle.Empty;
                var match=new PropertyCondition(AutomationElement.AutomationIdProperty,"workbench.parts.editor");
                cached=root.FindFirst(TreeScope.Descendants,match);
                if(cached==null) {
                    cached=root.FindFirst(TreeScope.Descendants,new OrCondition(
                        new PropertyCondition(AutomationElement.ClassNameProperty,"part editor"),
                        new PropertyCondition(AutomationElement.ClassNameProperty,"part editor has-watermark"),
                        new PropertyCondition(AutomationElement.ClassNameProperty,"part editor has-editor-actions")));
                }
                if(cached==null)return Rectangle.Empty;
                owner=hwnd;
            }
            var r=cached.Current.BoundingRectangle;
            if(r.IsEmpty || r.Width<80 || r.Height<80 || double.IsInfinity(r.X)){
                Clear();return Rectangle.Empty;
            }
            return Rectangle.Round(new RectangleF((float)r.X,(float)r.Y,(float)r.Width,(float)r.Height));
        }catch{ Clear();return Rectangle.Empty; }
    }
}

internal static class ExplorerBox {
    private static AutomationElement host,body;
    private static IntPtr owner;
    // Geometry is also used by offline tests. Only load UIA walkers when reading a live pane.
    private static class Walkers {
        internal static readonly TreeWalker Host = new TreeWalker(new OrCondition(
            new PropertyCondition(AutomationElement.AutomationIdProperty,"workbench.view.explorer"),
            new PropertyCondition(AutomationElement.ClassNameProperty,"composite viewlet explorer-viewlet")));
        internal static readonly TreeWalker Body = new TreeWalker(new OrCondition(
            new PropertyCondition(AutomationElement.ClassNameProperty,"welcome-view-content"),
            new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Tree)));
    }
    private static Rectangle Bounds(AutomationElement node){
        if(node==null)return Rectangle.Empty;
        var b=node.Current.BoundingRectangle;
        if(b.IsEmpty||b.Width<64||b.Height<64||Double.IsInfinity(b.X)||node.Current.IsOffscreen)return Rectangle.Empty;
        return Rectangle.Round(new RectangleF((float)b.X,(float)b.Y,(float)b.Width,(float)b.Height));
    }
    internal static void Clear(){
        host=null;body=null;owner=IntPtr.Zero;
    }
    // The tree or welcome pane ends immediately before Outline and Timeline.
    // Only the container role/class and geometry are read, never row names.
    internal static Rectangle Read(IntPtr hwnd){
        try{
            if(hwnd!=owner)Clear();
            if(host==null){
                var root=AutomationElement.FromHandle(hwnd);
                if(root==null)return Rectangle.Empty;
                host=Walkers.Host.GetFirstChild(root);
                if(host==null)return Rectangle.Empty;
                owner=hwnd;
            }
            var whole=Bounds(host);
            if(whole.IsEmpty){Clear();return Rectangle.Empty;}
            if(body==null)body=Walkers.Body.GetFirstChild(host);
            if(body==null)return Rectangle.Empty;
            var area=Rectangle.Intersect(whole,Bounds(body));
            if(area.IsEmpty||area.Width<whole.Width*.65){body=null;return Rectangle.Empty;}
            if(body.Current.ClassName=="welcome-view-content"){
                int edge=area.Top;
                var walker=TreeWalker.RawViewWalker;
                for(var element=walker.GetFirstChild(body);element!=null;element=walker.GetNextSibling(element)){
                    var box=element.Current.BoundingRectangle;
                    if(!box.IsEmpty&&box.Height>0&&box.Width>0&&box.Top<area.Bottom)
                        edge=Math.Max(edge,(int)Math.Ceiling(box.Bottom));
                }
                if(edge>=area.Bottom)return Rectangle.Empty;
                area=Rectangle.FromLTRB(area.Left,edge,area.Right,area.Bottom);
            }
            return area;
        }catch{Clear();return Rectangle.Empty;}
    }
    internal static int Limit(Rectangle area,int requested,double scale){
        int gap=(int)Math.Ceiling(12*scale);
        int room=Math.Min(area.Width-2*gap,area.Height-2*gap);
        int pixels=Math.Min(620,Math.Min(room,(int)Math.Round(requested*scale)));
        return pixels>=Math.Max(36,Math.Min(70,40*scale))?pixels:0;
    }
    internal static Rectangle Anchor(Rectangle area,Size size,double scale){
        return new Rectangle(area.X+(area.Width-size.Width)/2,area.Bottom-size.Height-(int)Math.Ceiling(12*scale),size.Width,size.Height);
    }
    internal static void Draw(Layer layer,IntPtr hwnd,Rectangle area,int requested,double scale,bool dim,int alpha){
        int limit=Limit(area,requested,scale);
        if(layer.Key=="off"||limit==0){layer.Hide();return;}
        var rect=Anchor(area,layer.Fit(limit),scale);
        if(!area.Contains(rect)){layer.Hide();return;}
        if(dim&&rect.Contains(Cursor.Position))alpha=Math.Min(alpha,27);
        layer.Draw(hwnd,area,rect,limit,Color.Transparent,alpha);
    }
}

internal sealed class Layer:IDisposable {
    private PictureWindow view;
    private Picture art;
    private Rectangle lastPlace;
    private int lastLimit,lastAlpha;
    private Color lastBackground;
    private int current=-1;
    private string failed;
    internal string Status="off";
    internal int Next=180;
    private bool enabled;
    private readonly Stopwatch dormant = new Stopwatch();
    internal string Key{get{return enabled && art!=null?art.Key:"off";}}
    internal int Index{get{return current;}}
    internal bool Invalid { get { return failed != null; } }
    internal void Use(string key, bool visible){
        // Keep brief tab switches cheap. An inactive layer must never draw,
        // and a long-lived hidden pane must release both frames and surfaces.
        enabled=visible && key!="off";
        if(!enabled){
            if(failed!=key)failed=null;
            if(art!=null){
                if(!dormant.IsRunning)dormant.Start();
                if(dormant.ElapsedMilliseconds>=1400 || (key!="off" && key!=art.Key))Dispose();
            }
            return;
        }
        dormant.Reset();
        if(key==failed || (art!=null && key==art.Key))return;
        Dispose();failed=null;
        try{art=new Picture(key);}catch(Exception){failed=key;Status="invalid";}
    }
    internal void Hide(){
        if(view!=null){view.Dispose();view=null;}
        current=-1;Status="off";Next=180;
    }
    internal Size Fit(int limit){return art.Fit(limit);}
    internal void Draw(IntPtr fg,Rectangle area,Rectangle place,int limit,Color background,int opacity){
        if(view==null || view.Handle==IntPtr.Zero || view.Target!=fg){
            Hide();view=new PictureWindow(fg);
        }
        view.EnsureAboveTarget();
        int index=art.Frame(out Next);
        if(!Companion.Diagnostics && current==index && lastPlace==place && lastLimit==limit && lastAlpha==opacity &&
           lastBackground==background && Win.IsWindowVisible(view.Handle))return;
        Bitmap surface=art.Surface(place.Size,limit,background,index);
        if(!view.PaintAt(place,surface,opacity,current!=index)){Hide();return;}
        current=index;lastPlace=place;lastLimit=limit;lastAlpha=opacity;lastBackground=background;
        if(!Companion.Diagnostics)return;
        int mask=Win.GetWindowLong(view.Handle,-20);
        int required=Win.NOACTIVATE|Win.TRANSPARENT|Win.LAYERED|Win.TOOLWINDOW;
        bool below=Win.GetAncestor(Win.WindowFromPoint(new Point(place.X+place.Width/2,place.Y+place.Height/2)),2)==fg;
        Status="image "+(place.X-area.X)+" "+(place.Y-area.Y)+" "+place.Width+" "+place.Height+" "+opacity+" "+((mask&required)==required?1:0)+" "+(below?1:0);
    }
    public void Dispose(){Hide();if(art!=null){art.Dispose();art=null;}}
}

internal sealed class Companion:ApplicationContext {
    internal static bool Diagnostics;
    private sealed class Options {
        internal int cornerSize,centerSize,alpha,pid,buttons,leftSize,leftAlpha;
        internal double zoom;
        internal string corner,center,left;
        internal Color background;
        internal bool dim,leftDim,hasTabs;

        private static bool Integer(string text, int min, int max, out int value) {
            return Int32.TryParse(text, NumberStyles.None, CultureInfo.InvariantCulture, out value)
                && value >= min && value <= max;
        }

        private static bool Flag(string text) {
            return text == "0" || text == "1";
        }

        internal static Options Parse(string line) {
            var v = line.Split(' ');
            if (v.Length != 19 || v[0] != "show" || v[18] != "explorer") return null;
            if (!Picture.Valid(v[1]) || !Picture.Valid(v[2]) || !Picture.Valid(v[13])) return null;
            // Fields 11 and 12 are reserved for compatibility with older hosts.
            if (!Flag(v[10]) || !Flag(v[11]) || !Flag(v[12]) || !Flag(v[16]) || !Flag(v[17])) return null;
            var o = new Options();
            int rgb;
            if (!Integer(v[3], 72, 320, out o.cornerSize) ||
                !Integer(v[4], 100, 264, out o.centerSize) ||
                !Integer(v[5], 25, 255, out o.alpha) ||
                !Double.TryParse(v[6], NumberStyles.Float, CultureInfo.InvariantCulture, out o.zoom) ||
                !(o.zoom >= 0.5 && o.zoom <= 4) ||
                !Integer(v[7], 0, Int32.MaxValue, out o.pid) ||
                !Integer(v[8], 0, 6, out o.buttons) ||
                v[9].Length != 6 ||
                !Int32.TryParse(v[9], NumberStyles.AllowHexSpecifier, CultureInfo.InvariantCulture, out rgb) ||
                !Integer(v[14], 72, 320, out o.leftSize) ||
                !Integer(v[15], 25, 255, out o.leftAlpha)) return null;
            o.corner = v[1];
            o.center = v[2];
            o.left = v[13];
            o.background = Color.FromArgb(255, Color.FromArgb(rgb));
            o.dim = v[10] == "1";
            o.leftDim = v[16] == "1";
            o.hasTabs = v[17] == "1";
            return o;
        }
    }
    private volatile Options opts;
    private volatile bool done, ping;
    private readonly System.Windows.Forms.Timer timer=new System.Windows.Forms.Timer();
    private readonly Layer corner=new Layer(), logo=new Layer(), left=new Layer();

    private readonly LayoutReader layout = new LayoutReader();
    private IntPtr owner;
    private string last="";
    private void Input(){
        try{
            string line;
            while((line=Console.ReadLine())!=null){
                if(line=="quit")break;
                if(line=="ping"){ping=true;continue;}
                if(line=="hide"){opts=null;continue;}
                var update = Options.Parse(line);
                if (update != null) opts = update;
            }
        }catch(IOException){}finally{done=true;}
    }
    internal Companion(){
        new Thread(Input){IsBackground=true}.Start();
        timer.Interval=70;
        timer.Tick+=delegate{try{Refresh();}catch(Exception ex){Hide("error "+ex.GetType().Name);}};
        timer.Start();
    }
    private void Report(string text){
        if(text==last)return;
        last=text;
        try{Console.WriteLine(text);Console.Out.Flush();}catch{done=true;}
    }
    private void Suppress(string why) {
        corner.Hide();left.Hide();logo.Hide();
        if (timer.Interval != 90) timer.Interval = 90;
        Report(why);
    }
    private void Hide(string why) {
        if (owner != IntPtr.Zero) layout.Invalidate();
        owner = IntPtr.Zero;
        Suppress(why);
        timer.Interval = 155;
    }
    // Reserve space for the center logo and shortcuts in an empty editor.
    internal static int FitCorner(Rectangle area,Rectangle logoRect,int shortcutTop,int rows,
        int requested,double scale,bool isLeft,bool editing,bool atBottom,out int pad,out int bottom){
        int limit=(int)Math.Min(620,Math.Min(requested*scale,Math.Min(area.Width*.40,area.Height*.45)));
        pad=(int)Math.Round(Math.Min(21*scale,limit*.18));
        bottom=atBottom?0:pad;
        if(isLeft&&editing)pad=Math.Max(pad,Math.Min((int)Math.Round(64*scale),area.Width/6));
        limit=Math.Min(limit,area.Width/2-pad-(int)Math.Ceiling(3*scale));
        if(!logoRect.IsEmpty){
            int beside=(isLeft?logoRect.Left-area.Left:area.Right-logoRect.Right)-pad;
            int below=area.Bottom-logoRect.Bottom-bottom;
            limit=Math.Min(limit,Math.Max(beside,below));
            if(shortcutTop>0){
                int side=(int)Math.Floor((area.Width-320*scale)/2)-pad;
                int gap=area.Height-shortcutTop-(int)Math.Ceiling((28*rows+6)*scale)-bottom;
                limit=Math.Min(limit,Math.Max(side,gap));
            }
        }
        return limit<46?0:limit;
    }
    internal static Rectangle AnchorCorner(Rectangle area,Size size,int pad,int bottom,bool isLeft){
        return new Rectangle(isLeft?area.Left+pad:area.Right-size.Width-pad,
            area.Bottom-size.Height-bottom,size.Width,size.Height);
    }
    private static void DrawCorner(Layer layer,IntPtr fg,Rectangle area,
        Rectangle logoRect,int shortcutTop,Options o,double scale){
        if(layer.Key=="off"){layer.Hide();return;}
        int pad,bottom;
        int limit=FitCorner(area,logoRect,shortcutTop,o.buttons,o.cornerSize,
            scale,false,o.hasTabs,false,out pad,out bottom);
        if(limit==0){layer.Hide();return;}
        Rectangle place=AnchorCorner(area,layer.Fit(limit),pad,bottom,false);
        int alpha=o.alpha;
        bool fade=o.dim;
        if(fade&&place.Contains(Cursor.Position))alpha=Math.Min(alpha,27);
        layer.Draw(fg,area,place,limit,Color.Transparent,alpha);
    }

    private void Refresh(){
        if(done){timer.Stop();layout.Dispose();Hide("stopped");corner.Dispose();left.Dispose();logo.Dispose();ExitThread();return;}
        // Acknowledge only from the drawing loop. A live reader thread alone
        // cannot tell the host whether painting or decoding has stalled.
        if(ping){
            ping=false;
            try{Console.WriteLine("pong");Console.Out.Flush();}catch{done=true;return;}
        }
        var o=opts;
        if(o==null){if(last!="hidden")Hide("hidden");return;}
        IntPtr fg=Win.GetForegroundWindow();
        if(fg!=owner || owner==IntPtr.Zero){
            if(owner!=IntPtr.Zero)Hide("waiting");
            string why=Win.CheckCode(fg,o.pid);
            if(why!=null){if(timer.Interval!=180)timer.Interval=180;Report(why);return;}
            owner=fg;
        }
        if(!Win.IsWindowVisible(fg)||Win.IsIconic(fg)){Hide("background");return;}
        Rectangle bounds=Win.Bounds(fg);
        bool wantsExplorer = o.left != "off";
        bool wantsEditor = o.corner != "off" || o.center != "off";
        bool timedOut;
        var position = layout.Poll(fg, bounds, wantsEditor, wantsExplorer,
            o.center != "off", o.buttons != 0, out timedOut);
        if (timedOut) {
            Suppress("layout-timeout");
            done = true;
            return;
        }
        if (position == null) { Suppress("waiting"); return; }
        var rect = position.Editor;
        var explorerArea = position.Explorer;
        int buttonY = position.ButtonY;
        bool picking = position.Picker;
        int dx = bounds.X - position.Source.Window.X, dy = bounds.Y - position.Source.Window.Y;
        if (!rect.IsEmpty) rect.Offset(dx, dy);
        if (!explorerArea.IsEmpty) explorerArea.Offset(dx, dy);
        if (buttonY >= 0) buttonY += dy;
        bool canEdit=rect.Width>=100&&rect.Height>=115;
        if(Win.GetForegroundWindow()!=fg||opts!=o){Hide("waiting");return;}
        corner.Use(o.corner, canEdit);
        logo.Use(o.center, canEdit);
        left.Use(o.left, !explorerArea.IsEmpty);
        if(!canEdit){
            corner.Hide();logo.Hide();
            if(!wantsExplorer||explorerArea.IsEmpty){
                left.Hide();
                if(timer.Interval!=155)timer.Interval=155;
                Report("no-editor-bounds");
                return;
            }
        }
        if(Win.GetForegroundWindow()!=fg||opts!=o){Hide("waiting");return;}
        double dpi=1;
        try{dpi=Math.Max(.75,Win.GetDpiForWindow(fg)/96.0);}catch(EntryPointNotFoundException){}
        double scale=o.zoom*dpi;
        var logoRect=Rectangle.Empty;
        int shortcutTop=-1;
        if(canEdit&&logo.Key!="off"&&!picking){
            // VS Code 1.151 centers the watermark and a column of commands with a 24px gap.
            // Measure the first command where UIA exposes it, otherwise use the layout metrics.
            bool buttons=o.buttons>0 && rect.Height>Math.Round(478*scale);
            int side=(int)Math.Min(256*scale,Math.Min(rect.Width-48*scale,rect.Height));
            int gap=(int)Math.Round(24*scale);
            int rowHeight=buttons?(int)Math.Round(o.buttons*28*scale):0;
            int center=rect.Top+(rect.Height-gap-rowHeight)/2;
            if(buttons && buttonY>=0 && Math.Abs(buttonY-(center+side/2+gap))<48*scale){
                center=buttonY-gap-side/2;
                shortcutTop=buttonY-rect.Top;
            }else if(buttons)shortcutTop=center+side/2+gap-rect.Top;
            int bleed=(int)Math.Ceiling((buttons?12:16)*scale);
            var target=new Rectangle(rect.Left+(rect.Width-side)/2-bleed,center-side/2-bleed,
                                     side+bleed*2,side+bleed*2);
            logoRect=Rectangle.Intersect(rect,target);
            int limit=(int)Math.Min(640,Math.Min(side,Math.Min(logoRect.Height,o.centerSize*scale)));
            if(limit>=52 && logoRect.Width<=1280 && logoRect.Height<=1280)
                logo.Draw(fg,rect,logoRect,limit,o.background,255);
            else{logo.Hide();logoRect=Rectangle.Empty;}
        }else logo.Hide();
        if(canEdit)DrawCorner(corner,fg,rect,logoRect,shortcutTop,o,scale);
        ExplorerBox.Draw(left,fg,explorerArea,o.leftSize,scale,o.leftDim,o.leftAlpha);
        bool hover = (o.dim && corner.Index >= 0) || (o.leftDim && left.Index >= 0);
        int delay = Math.Max(10, Math.Min(hover ? 90 : 145,
            Math.Min(left.Next, Math.Min(corner.Next,logo.Next))));
        if(timer.Interval!=delay)timer.Interval=delay;
        if(corner.Invalid || logo.Invalid || left.Invalid){
            Report("invalid-image");return;
        }
        // Emit one transition per visible state. Per-frame diagnostics are opt-in.
        if(Diagnostics)Report("visible "+rect.Width+" "+rect.Height+" "+shortcutTop+" "+(buttonY==-1?0:1)+"|"+corner.Status+"|"+logo.Status+"|"+corner.Index+" "+logo.Index+"|"+left.Status+"|"+left.Index+"|explorer");
        else Report("visible");
    }
    [STAThread]
    static void Main(string[] args){
        Diagnostics=args.Length==2&&args[1]=="--diagnostics";
        if(args.Length!=1&&!Diagnostics)return;
        Picture.Library=Path.GetFullPath(args[0]);
        try{Win.SetProcessDpiAwarenessContext(new IntPtr(-4));}catch(EntryPointNotFoundException){Win.SetProcessDPIAware();}
        Application.Run(new Companion());
    }
}
