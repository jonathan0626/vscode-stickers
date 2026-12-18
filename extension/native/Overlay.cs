// Transparent, mouse-pass-through companion for VS Code on Windows.
// Uses editor geometry. No document text or screenshots.
using System;
using System.IO;
using System.Text;
using System.Drawing;
using System.Drawing.Imaging;
using System.Drawing.Drawing2D;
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
    [DllImport("user32.dll")] internal static extern bool ShowWindow(IntPtr hwnd,int cmd);
    [DllImport("user32.dll")] internal static extern int GetWindowLong(IntPtr hwnd,int index);
    [DllImport("user32.dll")] internal static extern IntPtr WindowFromPoint(Point point);
    [DllImport("user32.dll")] internal static extern IntPtr GetAncestor(IntPtr h,uint ga);
    internal static string CheckCode(IntPtr h,int expected) {
        if(h==IntPtr.Zero || !IsWindowVisible(h) || IsIconic(h))return "background";
        var name=new StringBuilder(128);
        GetClassName(h,name,128);
        if(!name.ToString().StartsWith("Chrome_WidgetWin_",StringComparison.Ordinal))return "not-window";
        int pid;GetWindowThreadProcessId(h,out pid);
        try { using(var process=Process.GetProcessById(pid)) {
            string s=process.ProcessName;
            if(!s.Equals("Code",StringComparison.OrdinalIgnoreCase) && !s.Equals("Code - Insiders",StringComparison.OrdinalIgnoreCase))return "other-app";
            if(expected>0 && pid!=expected)return "other-code";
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
    internal readonly IntPtr ParentHandle;
    private Rectangle previous;
    private int alpha;
    private Bitmap previousSurface;
    public PictureWindow(IntPtr owner){
        ParentHandle=owner;
        var cp=new CreateParams();
        cp.Caption="vscode-stickers";
        cp.Style=unchecked((int)0x80000000); // WS_POPUP
        cp.ExStyle=Win.LAYERED|Win.NOACTIVATE|Win.TRANSPARENT|Win.TOOLWINDOW;
        cp.Parent=owner;
        CreateHandle(cp);
    }
    protected override void WndProc(ref Message msg){
        if(msg.Msg==0x84){msg.Result=new IntPtr(-1);return;} // HTTRANSPARENT
        if(msg.Msg==0x21){msg.Result=new IntPtr(3);return;} // MA_NOACTIVATE
        base.WndProc(ref msg);
    }
    internal bool PaintAt(Rectangle rect,Bitmap bmp,int opacity){
        if(Handle==IntPtr.Zero)return false;
        if(rect.Size==previous.Size && bmp==previousSurface && opacity==alpha){
            if(rect.Location!=previous.Location)Win.SetWindowPos(Handle,IntPtr.Zero,rect.Left,rect.Top,rect.Width,rect.Height,0x0014);
        }else{
            {
                IntPtr screen=Win.GetDC(IntPtr.Zero);
                IntPtr dc=Win.CreateCompatibleDC(screen);
                IntPtr hb=bmp.GetHbitmap(Color.FromArgb(0));
                IntPtr old=Win.SelectObject(dc,hb);
                try{
                    var pt=rect.Location;var size=rect.Size;var zero=Point.Empty;
                    var mix=new Win.Blend{Op=0,Flags=0,Alpha=(byte)opacity,Mode=1};
                    if(!Win.UpdateLayeredWindow(Handle,screen,ref pt,ref size,dc,ref zero,0,ref mix,2))return false;
                }finally{
                    Win.SelectObject(dc,old);Win.DeleteObject(hb);Win.DeleteDC(dc);Win.ReleaseDC(IntPtr.Zero,screen);
                }
            }
            previousSurface=bmp;alpha=opacity;
        }
        previous=rect;
        if(!Win.IsWindowVisible(Handle))Win.ShowWindow(Handle,4);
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

    internal static void Clear(){cached=null;owner=IntPtr.Zero;}
    internal static int FirstActionTop(Rectangle editor){
        if(cached==null)return -1;
        try{
            var button=cached.FindFirst(TreeScope.Descendants,new OrCondition(
               new PropertyCondition(AutomationElement.ClassNameProperty,"action-label watermark-entry"),
               new PropertyCondition(AutomationElement.ClassNameProperty,"watermark-entry")));
            if(button!=null){
                var b=button.Current.BoundingRectangle;
                if(!b.IsEmpty && b.Height>0 && b.Top>editor.Top && b.Top<editor.Bottom)
                    return (int)Math.Round(b.Top);
            }
        }catch{}
        return -1;
    }
    internal static Rectangle Read(IntPtr hwnd){
        try{
            if(owner!=hwnd || cached==null){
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
    private static readonly Condition hostRule=new OrCondition(
        new PropertyCondition(AutomationElement.AutomationIdProperty,"workbench.view.explorer"),
        new PropertyCondition(AutomationElement.ClassNameProperty,"composite viewlet explorer-viewlet"));
    private static readonly Condition contentRule=new OrCondition(
        new PropertyCondition(AutomationElement.ClassNameProperty,"welcome-view-content"),
        new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Tree));
    private static readonly TreeWalker hostWalker=new TreeWalker(hostRule),bodyWalker=new TreeWalker(contentRule);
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
                host=hostWalker.GetFirstChild(root);
                if(host==null)return Rectangle.Empty;
                owner=hwnd;
            }
            var whole=Bounds(host);
            if(whole.IsEmpty){Clear();return Rectangle.Empty;}
            if(body==null)body=bodyWalker.GetFirstChild(host);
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
    internal int Next=110;
    internal string Key{get{return art!=null?art.Key:"off";}}
    internal int Index{get{return current;}}
    internal void Use(string key){
        if(key==failed || (key==Key && failed==null))return;
        Dispose();failed=null;
        if(key!="off")try{art=new Picture(key);}catch(Exception){failed=key;Status="invalid";}
    }
    internal void Hide(){
        if(view!=null){view.Dispose();view=null;}
        current=-1;Status="off";Next=110;
    }
    internal Size Fit(int limit){return art.Fit(limit);}
    internal void Draw(IntPtr fg,Rectangle area,Rectangle place,int limit,Color background,int opacity){
        if(view==null || view.Handle==IntPtr.Zero || view.ParentHandle!=fg){
            Hide();view=new PictureWindow(fg);
        }
        int index=art.Frame(out Next);
        if(current==index && lastPlace==place && lastLimit==limit && lastAlpha==opacity &&
           lastBackground==background && Win.IsWindowVisible(view.Handle))return;
        Bitmap surface=art.Surface(place.Size,limit,background,index);
        if(!view.PaintAt(place,surface,opacity)){Hide();return;}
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
        internal bool dim,settings,dark,leftDim,hasTabs;
    }
    private volatile Options opts;
    private volatile bool done;
    private readonly System.Windows.Forms.Timer timer=new System.Windows.Forms.Timer();
    private readonly Layer corner=new Layer(), logo=new Layer(), left=new Layer();


    private IntPtr owner;
    private Rectangle rect,window,explorerArea;
    private long nextExplorer;
    private long deadline,pickerDeadline;
    private bool picking;
    private string last="";
    private int buttonY=-1,missed=0;
    private Options previous;
    private readonly Stopwatch uptime=Stopwatch.StartNew();
    private void Input(){
        try{
            string line;
            while((line=Console.ReadLine())!=null){
                if(line=="quit")break;
                if(line=="hide"){opts=null;continue;}
                var v=line.Split(' ');
                int size,alpha,pid,logoSize,rows,rgb,leftSize,leftAlpha;double zoom;
                if(v.Length!=19 || v[18]!="explorer" || !Picture.Valid(v[13]) ||
                   !Int32.TryParse(v[14],out leftSize)||leftSize<72||leftSize>320||
                   !Int32.TryParse(v[15],out leftAlpha)||leftAlpha<25||leftAlpha>255||
                   (v[16]!="1"&&v[16]!="0")||(v[17]!="1"&&v[17]!="0")||
                   v[0]!="show" || !Picture.Valid(v[1]) || !Picture.Valid(v[2]) ||
                   !Int32.TryParse(v[3],out size)||size<72||size>320||
                   !Int32.TryParse(v[4],out logoSize)||logoSize<100||logoSize>264||
                   !Int32.TryParse(v[5],out alpha)||alpha<25||alpha>255||
                   !Double.TryParse(v[6],NumberStyles.Float,CultureInfo.InvariantCulture,out zoom)||!(zoom>=.5&&zoom<=4)||
                   !Int32.TryParse(v[7],out pid)||pid<0||
                   !Int32.TryParse(v[8],out rows)||rows<0||rows>6||
                   v[9].Length!=6||!Int32.TryParse(v[9],NumberStyles.HexNumber,CultureInfo.InvariantCulture,out rgb))continue;
                opts=new Options{corner=v[1],center=v[2],cornerSize=size,centerSize=logoSize,alpha=alpha,
                     zoom=zoom,pid=pid,buttons=rows,background=Color.FromArgb(255,Color.FromArgb(rgb)),dim=v[10]=="1",settings=v[11]=="1",dark=v[12]=="1",
                     left=v[13],leftSize=leftSize,leftAlpha=leftAlpha,leftDim=v[16]=="1",hasTabs=v[17]=="1"};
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
    private void Hide(string why){
        corner.Hide();left.Hide();logo.Hide();
        if(timer.Interval!=155)timer.Interval=155;
        if(owner!=IntPtr.Zero){EditorBox.Clear();ExplorerBox.Clear();}
        nextExplorer=0;explorerArea=Rectangle.Empty;
        owner=IntPtr.Zero;rect=Rectangle.Empty;window=Rectangle.Empty;deadline=0;missed=0;buttonY=-1;pickerDeadline=0;picking=false;
        Report(why);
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
        if(done){timer.Stop();Hide("stopped");corner.Dispose();left.Dispose();logo.Dispose();ExitThread();return;}
        var o=opts;
        if(o==null){if(last!="hidden")Hide("hidden");return;}
        IntPtr fg=Win.GetForegroundWindow();
        if(fg!=owner || owner==IntPtr.Zero){
            if(owner!=IntPtr.Zero)Hide("waiting");
            string why=Win.CheckCode(fg,o.pid);
            if(why!=null){Report(why);return;}
            owner=fg;
        }
        if(!Win.IsWindowVisible(fg)||Win.IsIconic(fg)){Hide("background");return;}
        Rectangle bounds=Win.Bounds(fg);
        long now=uptime.ElapsedMilliseconds;
        bool wantsExplorer=o.left!="off";
        bool layoutChange=false;
        if(wantsExplorer&&(previous!=o||window.Size!=bounds.Size||now>=nextExplorer)){
            var surface=ExplorerBox.Read(fg);
            var oldArea=explorerArea;
            explorerArea=surface.IsEmpty?Rectangle.Empty:Rectangle.Intersect(surface,bounds);
            layoutChange=oldArea.Size!=explorerArea.Size;
            nextExplorer=uptime.ElapsedMilliseconds+(explorerArea.IsEmpty?500:layoutChange?85:250);
        }else if(wantsExplorer&&window.Location!=bounds.Location&&!explorerArea.IsEmpty){
            explorerArea.Offset(bounds.X-window.X,bounds.Y-window.Y);
        }else if(!wantsExplorer){
            if(nextExplorer!=0)ExplorerBox.Clear();
            nextExplorer=0;explorerArea=Rectangle.Empty;
        }
        if(window.Size!=bounds.Size||previous!=o||layoutChange||now>=deadline){
            var oldRect=rect;
            var box=EditorBox.Read(fg);
            if(!box.IsEmpty){rect=Rectangle.Intersect(box,bounds);missed=0;}
            else{missed++;rect=Rectangle.Empty;}
            buttonY=(!rect.IsEmpty&&o.center!="off"&&o.buttons!=0)?EditorBox.FirstActionTop(rect):-1;
            deadline=uptime.ElapsedMilliseconds+(missed>0?Math.Min(missed*240,1800):oldRect.Size!=rect.Size?90:360);
            previous=o;
        }else if(bounds.Location!=window.Location&&!rect.IsEmpty){
            rect.Offset(bounds.X-window.X,bounds.Y-window.Y);
            if(buttonY>=0)buttonY+=bounds.Y-window.Y;
        }
        window=bounds;
        bool canEdit=rect.Width>=100&&rect.Height>=115;
        if(!canEdit){
            corner.Hide();logo.Hide();
            if(!wantsExplorer||explorerArea.IsEmpty){left.Hide();Report("no-editor-bounds");return;}
        }
        if(Win.GetForegroundWindow()!=fg||opts!=o){Hide("waiting");return;}
        double dpi=1;
        try{dpi=Math.Max(.75,Win.GetDpiForWindow(fg)/96.0);}catch(EntryPointNotFoundException){}
        double scale=o.zoom*dpi;
        corner.Use(o.corner);left.Use(o.left);logo.Use(o.center);
        if(Win.GetForegroundWindow()!=fg||opts!=o){Hide("waiting");return;}
        if(o.center!="off" && now>=pickerDeadline){
            picking=EditorBox.InPicker(fg,rect);
            pickerDeadline=now+155;
        }else if(o.center=="off"){pickerDeadline=0;picking=false;}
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
        int delay=Math.Max(10,Math.Min((o.dim||o.leftDim)?70:100,Math.Min(left.Next,Math.Min(corner.Next,logo.Next))));
        if(timer.Interval!=delay)timer.Interval=delay;
        if((o.corner!="off" && corner.Key=="off")||(o.center!="off" && logo.Key=="off")||(o.left!="off" && left.Key=="off")){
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
