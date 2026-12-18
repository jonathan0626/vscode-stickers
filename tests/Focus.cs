using System;
using System.Drawing;
using System.Reflection;
using System.Windows.Automation;
using Bounds=System.Windows.Rect;

class VerifyFocus{
    static int passed=0;
    static Type cls;
    static int Result(string method,params object[] args){
        return (int)cls.GetMethod(method,BindingFlags.Static|BindingFlags.NonPublic).Invoke(null,args);
    }
    static void Assert(bool ok,string name){
        if(!ok)throw new Exception(name);
        passed++;
    }
    static void Test(Rectangle area,double scale){
        Func<double,double,double,double,Bounds> rect=(x,y,w,h)=>new Bounds(area.Left+scale*x,area.Top+scale*y,scale*w,scale*h);
        Assert(Result("FocusKind",ControlType.Edit,area,rect(990,843,500,88))==-1,"chat input lower right");
        Assert(Result("FocusKind",ControlType.Edit,area,rect(990,240,490,115))==-1,"middle of auxiliary bar");
        Assert(Result("FocusKind",ControlType.Edit,area,rect(80,811,160,50))==-1,"terminal focus");
        Assert(Result("FocusKind",ControlType.Edit,area,rect(40,911,1,14))==-1,"hidden terminal input");
        Assert(Result("FocusKind",ControlType.ListItem,area,rect(987,40,534,730))==-1,"sidebar list");
        Assert(Result("FocusKind",ControlType.ComboBox,area,rect(992,144,378,36))==-1,"sidebar combo");
        Assert(Result("FocusKind",ControlType.ComboBox,area,rect(230,31,610,29))==2,"centered combo");
        Assert(Result("FocusKind",ControlType.Edit,area,rect(130,-12,720,47))==2,"command palette over top edge");
        Assert(Result("FocusKind",ControlType.Edit,area,Bounds.Empty)==0,"xterm empty bounding box");
        Assert(Result("FocusKind",ControlType.Edit,area,rect(0,0,0,2))==0,"no width");
        Assert(Result("FocusKind",ControlType.MenuItem,area,rect(0,0,0,0))==1,"menu");
        Assert(Result("FocusKind",ControlType.Document,area,rect(10,80,70,400))==-1,"Webview Document");
    }
    static void Main(string[] args){
        foreach(string file in args){
            cls=Assembly.LoadFile(System.IO.Path.GetFullPath(file)).GetType("EditorBox");
            foreach(double sc in new double[]{0.8,1,1.25,1.5,2}){
                Test(new Rectangle(0,0,(int)(974*sc),(int)(757*sc)),sc);
                Test(new Rectangle(-1900,40,(int)(980*sc),(int)(751*sc)),sc);
            }
            foreach(string id in new string[]{"workbench.parts.panel","workbench.parts.sidebar","workbench.parts.auxiliarybar"})
                Assert(Result("ContainerKind",id,"")==-1,id);
            foreach(string cl in new string[]{"xterm-helper-textarea","xterm focus","part auxiliarybar","webview ready","part sidebar"})
                Assert(Result("ContainerKind","",cl)==-1,cl);
            foreach(string cl in new string[]{"quick-input-widget visible","quick-input-box","quick-input-list","monaco-dialog-box"})
                Assert(Result("ContainerKind","",cl)==1,cl);
            Assert(Result("ContainerKind","quickInput_list","")==1,"quickInput list");
            Console.WriteLine("Verified "+file+" with "+passed+" checks.");
            passed=0;
        }
    }
}
