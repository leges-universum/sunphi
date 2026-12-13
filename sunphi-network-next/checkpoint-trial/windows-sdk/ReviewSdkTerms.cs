using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Windows.Forms;

internal static class ReviewSdkTerms
{
    [STAThread]
    static int Main(string[] args)
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        if (args.Length < 1) return 1;
        using (var parent = Process.GetProcessById(int.Parse(args[0])))
        using (var form = new Form())
        using (var timer = new Timer())
        {
            form.Text = "DueByte Home - Microsoft SDK terms";
            form.StartPosition = FormStartPosition.CenterScreen;
            form.ClientSize = new Size(700, 530);
            form.MinimumSize = new Size(480, 430);
            form.AutoScaleMode = AutoScaleMode.Dpi;
            form.Font = SystemFonts.MessageBoxFont;
            var layout = new TableLayoutPanel { Dock = DockStyle.Fill, Padding = new Padding(16), ColumnCount = 1, RowCount = 4 };
            layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
            layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
            layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            var intro = new Label { AutoSize = true, Dock = DockStyle.Fill, Text =
                "These Microsoft Windows SDK terms apply only to d3dcompiler_47.dll and dxil.dll in DueByte Home.",
                Margin = new Padding(3, 0, 3, 9) };
            if (args.Length == 2 && args[1] == "update")
                intro.Text += "\r\n\r\nIf setup takes longer than 3 minutes, the updater restores your previous version. To review at your own pace, close Home and run DueByte.exe from the new package.";
            var document = new RichTextBox { Dock = DockStyle.Fill, ReadOnly = true, DetectUrls = false,
                AccessibleName = "Microsoft Windows SDK license", BackColor = SystemColors.Window };
            document.LoadFile(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "Windows-SDK-License.rtf"));
            var consent = new CheckBox { AutoSize = true, Dock = DockStyle.Fill, Margin = new Padding(3, 12, 3, 9),
                Text = "I accept the Microsoft terms for these two components." };
            var buttons = new FlowLayoutPanel { AutoSize = true, Dock = DockStyle.Fill, FlowDirection = FlowDirection.RightToLeft };
            var accept = new Button { Text = "Accept and continue", AutoSize = true, Padding = new Padding(8, 4, 8, 4), Enabled = false, DialogResult = DialogResult.OK };
            var decline = new Button { Text = "Decline", AutoSize = true, Padding = new Padding(8, 4, 8, 4), DialogResult = DialogResult.Cancel };
            consent.CheckedChanged += delegate { accept.Enabled = consent.Checked; };
            form.CancelButton = decline;
            buttons.Controls.Add(accept);
            buttons.Controls.Add(decline);
            layout.Controls.Add(intro, 0, 0);
            layout.Controls.Add(document, 0, 1);
            layout.Controls.Add(consent, 0, 2);
            layout.Controls.Add(buttons, 0, 3);
            form.Controls.Add(layout);
            timer.Interval = 500;
            timer.Tick += delegate { if (parent.HasExited) form.Close(); };
            timer.Start();
            return form.ShowDialog() == DialogResult.OK && consent.Checked && !parent.HasExited ? 20 : 10;
        }
    }
}
