package {
    import flash.external.ExternalInterface;
    import flash.utils.getDefinitionByName;
    import flash.utils.setTimeout;

    public class EasyGvg {
        private static var ticket:String;
        private static var player:Object;
        private static var expires:Number;
        private static var info:Object;
        private static var pending:Boolean;
        private static var loadAfter:Number = 0;
        private static var enterAfter:Number = 0;

        public static function install():void {
            try { ExternalInterface.addCallback("easyGvg", run); } catch (error:Error) {}
        }
        private static function lookup(name:String):Class {
            return getDefinitionByName(name) as Class;
        }
        private static function view():String {
            var boxes:Class = lookup("com.tencent.morefun.naruto.plugin.ui.box.BoxManager");
            var names:Class = lookup("def.BoxDef");
            if (boxes["isShowingByName"]("MixGvgMainView") ||
                ("MIX_GVG_VIEW" in names && boxes["isShowingByName"](names["MIX_GVG_VIEW"]))) return "cross";
            if (boxes["isShowingByName"](names["GVG_VIEW"])) return "war";
            return "";
        }
        private static function loadPage(mode:String, now:Number):String {
            if (now >= loadAfter) {
                loadAfter = now + 300000;
                var link:Class = lookup("task.commands.HrefEventCommand");
                var open:Object = new link(mode == "cross" ? "gotoGuild,26900905" : "gotoGuild,26900605");
                open.call();
            }
            return "loading";
        }
        private static function request(id:String, mode:String, now:Number, canTravel:Boolean):String {
            var query:Class;
            try { query = lookup("gvg.command.RequestGvgInfoCommand"); }
            catch (missing:Error) { return canTravel ? loadPage(mode, now) : "busy"; }
            var events:Class = lookup("com.tencent.morefun.framework.base.CommandEvent");
            var cmd:Object = new query();
            var finish:Function = function(event:Object):void {
                cmd.removeEventListener(events["FINISH"], finish);
                cmd.removeEventListener(events["FAILD"], finish);
                if (ticket != id) return;
                pending = false;
                if (event.type == events["FINISH"]) info = cmd.gvgInfo;
            };
            cmd.addEventListener(events["FINISH"], finish);
            cmd.addEventListener(events["FAILD"], finish);
            pending = true;
            cmd.call();
            return "pending";
        }
        // Observe only the entry command and new game tips for this attempt.
        // Never export game text or infer capacity from an arbitrary failure code.
        private static var entryId:String;
        private static var entryFull:Boolean;
        private static function fullText(value:*):Boolean {
            if (!(value is String)) return false;
            var text:String = value.replace(/\s+/g,"");
            return /(?:战场|忍界大战|忍战|参战|参赛|上阵|出战|^人数)(?:的|当前|参加|参与|参战|进入|参赛){0,2}(?:人数|人员|名额|席位|人)?(?:已(?:经)?满|满员|人满|满了|(?:已|已经)?达到?上限)|^(?:人满|满员)|人数已满.{0,12}(?:战场|鼓舞)/.test(text);
        }
        private static function fullTip(node:Object, depth:int):Boolean {
            if (!node || depth > 5) return false;
            if ("text" in node && fullText(node.text)) return true;
            if ("numChildren" in node) {
                for (var i:int = 0; i < node.numChildren && i < 24; i++)
                    if (fullTip(node.getChildAt(i), depth + 1)) return true;
            }
            return false;
        }
        private static function observe(cmd:Object, id:String):void {
            entryId = id;
            entryFull = false;
            var layer:Object;
            var failed:String = lookup("com.tencent.morefun.framework.base.CommandEvent")["FAILD"];
            var onFailure:Function = function(e:Object):void {
                if (entryId != id) return;
                for each (var source:Object in [cmd,e]) {
                    for each (var key:String in ["errorMsg","errorMessage","message","msg"]) {
                        if (key in source && fullText(source[key])) entryFull = true;
                    }
                }
            };
            var added:Function = function(e:Object):void {
                if (entryId != id) return;
                var node:Object = e.target;
                try {
                    if (fullTip(node,0)) entryFull = true;
                    // Some tips are populated just after being attached.
                    else setTimeout(function():void {
                        try {
                            if (entryId == id && node.stage && fullTip(node,0)) entryFull = true;
                        } catch (ignored:Error) {}
                    }, 50);
                } catch (ignored:Error) {}
            };
            setTimeout(function():void {
                cmd.removeEventListener(failed,onFailure);
                if (layer) layer.removeEventListener("added",added,true);
            }, 10000);
            cmd.addEventListener(failed,onFailure);
            try {
                var layers:Class = lookup("com.tencent.morefun.naruto.plugin.ui.layer.LayerManager");
                var names:Class = lookup("com.tencent.morefun.naruto.plugin.ui.layer.def.LayerDef");
                layer = layers["singleton"].findLayerByName(names["GAME_TIP"]);
                if (layer) layer.addEventListener("added",added,true);
            } catch (ignored:Error) {}
        }
        // Query callbacks only cache state. A separate, short-lived ticket authorizes one attempt.
        private static function run(action:String, id:String, mode:String):String {
            try {
                var now:Number = new Date().time;
                var hour:int = new Date(now + 28800000).hoursUTC;
                if (hour < 19 || hour >= 23 || !id || (mode != "war" && mode != "cross" && mode != "both")) return "closed";
                var app:Object = lookup("base.ApplicationData")["singleton"];
                var p:Object = app.selfInfo;
                if (action == "result") {
                    if (entryId != id || !p || player !== p) return "expired";
                    if (entryFull) return "full";
                    return view() == mode ? "inside:" + mode : "pending";
                }
                var scene:Object = app.globelInfo;
                if (!p || !(scene.sceneId > 0) || (scene.sceneToId && scene.sceneToId != scene.sceneId)) return "busy";
                if (action == "query") {
                    ticket = id;
                    player = p;
                    expires = now + 10000;
                    info = null;
                    pending = false;
                }
                if (ticket != id || player !== p || now >= expires) return "expired";
                var inside:String = view();
                if (inside) return "inside:" + inside;
                if (app.isFightLock || p.isBattling || p.isInDungeon || p.isEscort || Number(p.teamId) > 0) return "busy";
                var canTravel:Boolean = p.state.getFlagByName("ACTION_CAN_CHANGE_SCENE") && p.state.getFlagByName("ACTION_CAN_TRANSPORT");
                if (!canTravel) {
                    // The spring can block transport. Only read eligibility at
                    // home so the scheduler can decide whether to leave it.
                    if (action != "query" && action != "poll") return "busy";
                    var world:Class = lookup("world.SceneConfig");
                    if (String(world["getSceneInfo"](scene.sceneId).name).indexOf("家园") != 0) return "busy";
                }
                if (action == "query") return request(id, mode, now, canTravel);
                if (pending) return "pending";
                if (!info || info.round == null || !(info.round >= 0) || int(info.round) != info.round) return "unknown";
                if (action == "poll") return "ready:" + int(info.round) + ":" +
                    (info.canEnter === true ? "1" : "0") + (info.canEnterMixGvg === true ? "1" : "0");
                if (action != "enter" || now < enterAfter || mode == "both" ||
                    (mode == "war" ? info.canEnter !== true : info.canEnterMixGvg !== true)) return "blocked";
                var entrance:Class;
                try {
                    entrance = lookup(mode == "war" ? "gvg.command.OpenGvgPanelCommand" :
                        "com.tencent.morefun.naruto.plugin.gvg.commands.RequestMixGvgEnterCommand");
                } catch (missing:Error) { return loadPage(mode, now); }
                var cmd:Object = new entrance();
                if (mode == "war") cmd.type = 0;
                observe(cmd,id);
                ticket = null;
                enterAfter = now + 15000;
                cmd.call();
                return entryFull ? "full" : "sent";
            } catch (error:Error) { return "unknown"; }
        }
    }
}
EasyGvg.install();
