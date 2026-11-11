-- @author eScape <https://github.com/escapepz/ZUL>

-- media/lua/shared/zul.lua (zul2 compat shim)
-- Sole seam for require("zul"): forwards to the real zul2 module at shared/zul2/zul.lua
-- (ZUL._VERSION = "2.0.0"). This file sorts before shared/zul2/zul.lua case-insensitively,
-- so this require pre-loads the real module and LoadDirBase skips it afterwards (already
-- in LuaManager.loaded); every later require("zul") hits the cached module.
return require("zul2/zul")
