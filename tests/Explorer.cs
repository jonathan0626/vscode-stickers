using System;
using System.Reflection;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
class AreaCheck{
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr ctx);
    static BindingFlags flags=BindingFlags.NonPublic|BindingFlags.Static;
    static int n=0;
    static void Assert(bool good,string err){
        if(!good)throw new Exception(err);++n;
    }
    static int Run(string[] args){
        SetProcessDpiAwarenessContext(new IntPtr(-4));
        var asm=Assembly.LoadFile(Path.GetFullPath(args[0]));
        var type=asm.GetType("ExplorerBox");
        var calc=type.GetMethod("Limit",flags);
        var place=type.GetMethod("Anchor",flags);
        foreach(double sc in new double[]{.5,.75,1,1.25,1.5,2,2.5,4})
        foreach(int w in new int[]{60,80,139,180,230,300,440,682,1013})
        foreach(int h in new int[]{44,70,110,142,264,500,710,906,1424})
        foreach(int px in new int[]{72,128,144,215,320}){
            var area=new Rectangle(-1375,93,w,h);
            int side=(int)calc.Invoke(null,new object[]{area,px,sc});
            if(side<=0)continue;
            foreach(Size s in new Size[]{new Size(side,side),new Size(side,side/2),new Size(side/3,side)}){
                var target=(Rectangle)place.Invoke(null,new object[]{area,s,sc});
                Assert(area.Contains(target),"clipped");
                Assert(area.Bottom-target.Bottom>=Math.Ceiling(12*sc),"no padding");
                Assert(Math.Abs((target.X-area.X)*2+target.Width-area.Width)<=1,"not centered");
            }
        }
        Console.WriteLine(args[0]+" geometry checks passed "+n);
        return 0;
    }
    [STAThread] static int Main(string[] args){try{return Run(args);}catch(Exception e){Console.WriteLine(e.Message);return 1;}}
}
