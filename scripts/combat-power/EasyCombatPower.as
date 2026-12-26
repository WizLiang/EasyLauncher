package {
    import flash.display.DisplayObject;
    import flash.display.DisplayObjectContainer;
    import flash.display.Sprite;
    import flash.external.ExternalInterface;
    import flash.text.TextField;
    import flash.text.TextFormat;
    import flash.utils.clearTimeout;
    import flash.utils.describeType;
    import flash.utils.getDefinitionByName;
    import flash.utils.getQualifiedClassName;
    import flash.utils.setTimeout;

    // Keeps a local ledger of the day's combat power gain. The current value is polled
    // and every change is pushed to the launcher, which stores it on disk; the dialog
    // row only mirrors the running total, so the game's own record list (a virtual
    // list with a fixed length) no longer limits the number.
    public class EasyCombatPower {
        private static const DIALOG:String = "com.tencent.morefun.naruto.plugin.hud.view.combatChange::CombatChangePanel";
        private static const LAYOUT:String = "com.tencent.morefun.naruto.plugin.ui.components.layouts::EasyLayout";
        private static const ROW_NAME:String = "easyCombatPowerRow";
        private static const TICK_MS:int = 1000;
        private static const DAY_START_HOUR:int = 5;
        // The protocol class exposes the value as an accessor, so the first candidate
        // that resolves to a positive number is remembered and reused afterwards.
        private static const FIELDS:Array = ["battlePower", "delayBattlePower", "combatPower", "fightPower", "power"];
        // Built from code points so the compiler encoding cannot mangle the label.
        private static var LABEL:String = String.fromCharCode(26412, 27425, 19978, 32447, 24635, 25112, 21147, 22686, 24133);

        private static var enabled:Boolean;
        private static var root:DisplayObjectContainer;
        private static var timer:uint;
        private static var dialog:DisplayObject;
        private static var powerField:String = "";
        private static var identity:String = "";
        private static var last:Number = NaN;
        private static var total:int;
        private static var day:Number = NaN;
        private static var greeted:String = "";
        private static var probed:Boolean;
        private static var missed:int;
        private static var rowNegative:Boolean;
        private static var away:int;

        // Invoked by the install() call that CompileBridge.java appends to the ABC
        // script initializer.
        public static function install():void {
            if (!ExternalInterface.available) return;
            ExternalInterface.addCallback("easyCombatPower", run);
        }

        private static function run(action:String, data:String = ""):String {
            // Weekly peaks also need the initial value and unchanged values after
            // Monday rollover. Do not start, reset or probe the session ledger here.
            if (action == "weekly") {
                try {
                    var self:Object = player();
                    if (!self || self.isBattling) return "";
                    var power:Number = reading(self, true);
                    if (!isFinite(power) || power <= 0 || power != Math.floor(power)) return "";
                    return String(self.uin) + ":" + String(power);
                } catch (error:Error) { return ""; }
            }
            if (action == "currency") return currencySnapshot();
            if (action == "watch") return start();
            if (action == "stop") { stop(); return "ok"; }
            if (action == "reset") { resetLedger(); return "ok"; }
            return "unknown";
        }

        // Read-only balance polling for the launcher's daily currency report. Battle
        // snapshots are temporary protocol objects and must not become a baseline.
        private static function currencySnapshot():String {
            try {
                var self:Object = player();
                if (!self || self.isBattling) return "";
                var money:Number = amount(read(self, "money"));
                var coupons:Number = amount(read(self, "dianquan"));
                if (!isFinite(money) || money < 0 || Math.floor(money) != money ||
                    !isFinite(coupons) || coupons < 0 || Math.floor(coupons) != coupons) return "";
                return '{"uin":"' + text(self.uin) + '","svr":"' + text(self.svrId) +
                    '","money":' + Math.round(money) + ',"dianquan":' + Math.round(coupons) + '}';
            } catch (error:Error) { return ""; }
        }

        private static function start():String {
            if (enabled) return "ok";
            try {
                var manager:Class = getDefinitionByName("com.tencent.morefun.naruto.plugin.ui.layer.LayoutManager") as Class;
                root = manager["singleton"]["stage"] as DisplayObjectContainer;
            } catch (error:Error) { return "unavailable"; }
            if (!root) return "unavailable";
            enabled = true;
            schedule();
            return "ok";
        }

        private static function stop():void {
            enabled = false;
            if (timer) { clearTimeout(timer); timer = 0; }
            removeRow();
        }

        // A new login starts from the value already showing, even when the movie is reused.
        private static function resetLedger():void {
            total = 0;
            last = NaN;
            day = currentDay();
            greeted = "";
            away = 0;
            removeRow();
        }

        // The launcher only logs the changes; every login starts the total from zero, so
        // nothing is carried over from an earlier session of the same day.
        private static function schedule():void {
            if (!enabled) return;
            timer = setTimeout(tick, TICK_MS);
        }

        private static function tick():void {
            timer = 0;
            if (!enabled || !root) return;
            try {
                var self:Object = player();
                if (self) { away = 0; observe(self); }
                else if (identity && ++away >= 2) {
                    // The player model is cleared on logout; a later login starts from zero.
                    identity = "";
                    resetLedger();
                }
            } catch (error:Error) {}
            schedule();
        }

        private static function player():Object {
            var app:Object = (getDefinitionByName("base.ApplicationData") as Class)["singleton"];
            return app ? app["selfInfo"] : null;
        }

        private static function observe(self:Object):void {
            // 战斗中的 selfInfo 是临时战斗快照，不代表角色战力，期间不采样。
            if (self.isBattling) return;
            var current:Number = reading(self);
            if (isNaN(current)) return;
            var who:String = String(self.uin) + "|" + String(self.role) + "|" + String(self.svrId);
            if (who != identity) {
                identity = who;
                last = NaN;
                total = 0;
                day = currentDay();
                greeted = "";
                removeRow();
            }
            var today:Number = currentDay();
            if (day != today) {
                // 05:00 rollover: the new game day starts from the value already showing,
                // so the boundary itself adds nothing.
                day = today;
                total = 0;
                last = current;
                send('{"kind":"reset","day":' + today + "}");
            }
            if (greeted != who) {
                // The launcher only needs the character to name the log file.
                greeted = who;
                send('{"kind":"hello","uin":"' + text(self.uin) + '","role":"' + text(self.role) +
                    '","svr":"' + text(self.svrId) + '"}');
            }
            if (isNaN(last)) { last = current; refreshRow(); return; }
            if (current == last) { refreshRow(); return; }
            var delta:int = int(current - last);
            last = current;
            total += delta;
            refreshRow();
            send('{"kind":"gain","delta":' + delta + ',"power":' + Math.round(current) + ',"total":' + total +
                ',"day":' + day + ',"time":"' + clock() + '"}');
        }

        private static function reading(self:Object, weekly:Boolean = false):Number {
            if (!weekly && powerField) {
                var cached:Number = amount(read(self, powerField));
                if (!isNaN(cached) && cached > 0) return cached;
            }
            for each (var name:String in FIELDS) {
                var value:Number = amount(read(self, name));
                if (isFinite(value) && value > 0) {
                    if (!weekly) powerField = name;
                    return value;
                }
            }
            // A wrong guess is reported once with every numeric member so the field can
            // be corrected instead of silently showing a wrong total.
            if (!weekly && !probed) { probed = true; probe(self); }
            return NaN;
        }

        // Sealed protocol classes throw on an unknown member, so every probe read is
        // guarded instead of relying on undefined.
        private static function read(self:Object, name:String):Object {
            try { return self[name]; } catch (error:Error) { return null; }
        }

        private static function amount(value:Object):Number {
            // The protocol fields are int, which is not a Number instance, so the type
            // check has to go through typeof.
            if (typeof value == "number") return Number(value);
            if (value is String) {
                var flat:String = String(value).replace(/,/g, "");
                if (flat && /^[0-9]+$/.test(flat)) return Number(flat);
            }
            return NaN;
        }

        private static function probe(self:Object):void {
            var lines:Array = ["fields:"];
            try {
                var type:XML = describeType(self);
                for each (var decl:XML in type..variable) addProbe(lines, self, String(decl.@name));
                for each (var access:XML in type..accessor) addProbe(lines, self, String(access.@name));
            } catch (error:Error) {}
            send('{"kind":"probe","text":"' + safe(lines.join(" ")) + '"}');
        }

        private static function addProbe(lines:Array, self:Object, name:String):void {
            if (lines.length > 30) return;
            var value:Object;
            try { value = self[name]; } catch (error:Error) { return; }
            if (typeof value == "number") lines.push(name + "=" + value);
        }

        private static function currentDay():Number {
            var wall:Date = new Date((new Date()).time + 28800000);
            var index:Number = Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate());
            if (wall.getUTCHours() < DAY_START_HOUR) index -= 86400000;
            return Math.floor(index / 86400000);
        }

        private static function clock():String {
            var wall:Date = new Date((new Date()).time + 28800000);
            return pad2(wall.getUTCHours()) + ":" + pad2(wall.getUTCMinutes()) + ":" + pad2(wall.getUTCSeconds());
        }

        private static function pad2(value:int):String {
            return value < 10 ? "0" + value : String(value);
        }

        private static function text(value:Object):String {
            return value == null ? "" : safe(String(value));
        }

        private static function safe(value:String):String {
            return value.replace(/\\/g, "\\\\").replace(/"/g, "\\\"").replace(/[\r\n]+/g, " ");
        }

        private static function send(json:String):void {
            try { if (ExternalInterface.available) ExternalInterface.call("easyReportCombatPower", json); }
            catch (error:Error) {}
        }

        private static function refreshRow():void {
            var host:DisplayObjectContainer = dialogHost();
            if (!host) return;
            var row:DisplayObjectContainer = host.getChildByName(ROW_NAME) as DisplayObjectContainer;
            if (!row) {
                row = buildRow(host);
                if (!row) return;
            }
            var gain:TextField = row.getChildByName("add_tf") as TextField;
            var value:String = format(total);
            if (gain && gain.text != value) gain.text = value;
            var negative:Boolean = total < 0;
            if (gain && negative != rowNegative) {
                // The game colours the gain column by sign at runtime, so follow the
                // source row's current style when the running total crosses zero.
                rowNegative = negative;
                var source:TextField = gainSource(host);
                if (source) {
                    var style:TextFormat = source.getTextFormat();
                    if (style) {
                        gain.defaultTextFormat = style;
                        gain.setTextFormat(style);
                    }
                    gain.filters = source.filters;
                }
            }
        }

        private static function format(sum:int):String {
            return sum > 0 ? "+" + sum : String(sum);
        }

        private static function removeRow():void {
            var host:DisplayObjectContainer = dialog as DisplayObjectContainer;
            if (!host) return;
            var row:DisplayObject = host.getChildByName(ROW_NAME);
            if (row) host.removeChild(row);
            dialog = null;
        }

        // The dialog is destroyed when closed, so the cached node is only reused while
        // it still sits in the display tree; a fresh search walks the stage otherwise.
        private static function dialogHost():DisplayObjectContainer {
            if (dialog && !dialog.stage) dialog = null;
            if (!dialog) {
                // A full stage walk every tick is too costly while the dialog is closed,
                // so the search is retried every third tick instead.
                if (++missed < 3) return null;
                missed = 0;
                var found:Array = [];
                collectByClass(root, DIALOG, found, {count: 0});
                for each (var node:DisplayObject in found) {
                    if (shownInTree(node)) { dialog = node; break; }
                }
            }
            return dialog as DisplayObjectContainer;
        }

        // Labels are cloned from a live row instead of the item asset: the asset's own
        // default font is larger than the runtime one and carries extra graphics.
        private static function buildRow(host:DisplayObjectContainer):DisplayObjectContainer {
            var timeSrc:TextField = firstNamed(host, "time_tf");
            var addSrc:TextField = gainSource(host);
            if (!timeSrc || !addSrc) return null;
            rowNegative = total < 0;
            var row:DisplayObjectContainer = new Sprite();
            var label:TextField = cloneField(timeSrc, LABEL);
            label.name = "time_tf";
            row.addChild(label);
            var gain:TextField = cloneField(addSrc, format(total));
            gain.name = "add_tf";
            row.addChild(gain);
            row.name = ROW_NAME;
            row.mouseEnabled = false;
            var layout:DisplayObject = findLayout(host);
            if (layout) {
                row.x = layout.x;
                row.y = layout.y + layout.height + 2;
            }
            host.addChild(row);
            return row;
        }

        private static function firstNamed(host:DisplayObjectContainer, name:String):TextField {
            var found:Array = [];
            collectNamed(host, name, found, {count: 0});
            return found.length ? found[0] as TextField : null;
        }

        // The gain column is coloured by sign at runtime, so the sample row must share
        // the total's sign or the new row would show the wrong colour.
        private static function gainSource(host:DisplayObjectContainer):TextField {
            var found:Array = [];
            collectNamed(host, "add_tf", found, {count: 0, all: true});
            if (!found.length) return null;
            var negative:Boolean = total < 0;
            for each (var field:TextField in found) {
                var flat:String = String(field.text).replace(/\s+/g, "");
                if (negative == (flat.charAt(0) == "-")) return field;
            }
            return found[0] as TextField;
        }

        private static function collectNamed(node:DisplayObject, name:String, out:Array, budget:Object):void {
            if (!node || budget.count >= 40000 || (!budget.all && out.length)) return;
            budget.count += 1;
            try {
                if (node is TextField && node.name == name) { out.push(node); return; }
                var container:DisplayObjectContainer = node as DisplayObjectContainer;
                if (!container) return;
                for (var i:int = 0; i < container.numChildren; i++)
                    collectNamed(container.getChildAt(i), name, out, budget);
            } catch (error:Error) {}
        }

        private static function findLayout(host:DisplayObjectContainer):DisplayObject {
            var found:Array = [];
            collectByClass(host, LAYOUT, found, {count: 0});
            return found.length ? found[0] as DisplayObject : null;
        }

        private static function cloneField(source:TextField, text:String):TextField {
            var field:TextField = new TextField();
            var format:TextFormat = source.getTextFormat();
            if (format) field.defaultTextFormat = format;
            field.width = source.width;
            field.height = source.height;
            field.x = source.x;
            field.y = source.y;
            field.filters = source.filters;
            field.embedFonts = source.embedFonts;
            field.multiline = false;
            field.wordWrap = false;
            field.mouseEnabled = false;
            field.selectable = false;
            field.text = text;
            if (format) field.setTextFormat(format);
            return field;
        }

        private static function collectByClass(node:DisplayObject, name:String, out:Array, budget:Object):void {
            if (!node || budget.count >= 40000) return;
            budget.count += 1;
            try {
                if (getQualifiedClassName(node) == name) { out.push(node); return; }
                var container:DisplayObjectContainer = node as DisplayObjectContainer;
                if (!container) return;
                for (var i:int = container.numChildren - 1; i >= 0; i--)
                    collectByClass(container.getChildAt(i), name, out, budget);
            } catch (error:Error) {}
        }

        private static function shownInTree(node:DisplayObject):Boolean {
            var current:DisplayObject = node;
            while (current) {
                if (!current.visible) return false;
                current = current.parent;
            }
            return true;
        }
    }
}
