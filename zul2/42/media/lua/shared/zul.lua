-- @author eScape <https://github.com/escapepz/ZUL>

-- media/lua/shared/zul.lua
-- LuaManager.LoadDirBase (42.23.0) runs this file before shared/zul2/zul.lua, and
-- RunLuaInternal gives back the kept value of a name in LuaManager.loaded: the require
-- below loads the real module once, and the pass over the folder does not run it again.
return require("zul2/zul")
