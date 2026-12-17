# Prints the primary monitor's device id, the value OBS stores as monitor_id for a Display Capture source.
# Used by add-share-scenes.js.
Add-Type @"
using System; using System.Runtime.InteropServices;
public class Mon {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] public struct DD { public int cb;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=32)] public string Name;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=128)] public string Str;
    public int Flags;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=128)] public string Id;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=128)] public string Key; }
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern bool EnumDisplayDevices(string dev, uint i, ref DD d, uint f);
  public static string Primary() {
    for (uint a = 0; ; a++) { var d = new DD(); d.cb = Marshal.SizeOf(d);
      if (!EnumDisplayDevices(null, a, ref d, 0)) return "";
      if ((d.Flags & 4) == 0) continue;
      var m = new DD(); m.cb = Marshal.SizeOf(m);
      if (EnumDisplayDevices(d.Name, 0, ref m, 1)) return m.Id; return ""; } } }
"@
[Mon]::Primary()
