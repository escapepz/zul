@echo off
rem Gate 2 launcher: compiles PzKahluaRunner against the local projectzomboid.jar
rem and runs TESTS\specs_gate2 on the real Kahlua VM. Requires a local JDK and
rem a Project Zomboid install (projectzomboid.jar + stdlib.lua). Dev-time only.
rem PZ_HOME overrides the install dir; extra args forward to PzKahluaRunner.
if "%PZ_HOME%"=="" set "PZ_HOME=C:\Program Files (x86)\Steam\steamapps\common\ProjectZomboid"
for %%I in ("%~dp0..") do set "ROOT=%%~fI"
set "KIT=%ROOT%\node_modules\pz_lua_testkit"
set "BUILD=%ROOT%\TESTS\vendor\gate2-build"
if not exist "%BUILD%" mkdir "%BUILD%"
javac -encoding UTF-8 -d "%BUILD%" -cp "%PZ_HOME%\projectzomboid.jar" "%KIT%\src\gate2\java\PzKahluaRunner.java"
if errorlevel 1 exit /b 1
pushd "%PZ_HOME%"
java -cp "%PZ_HOME%\projectzomboid.jar;%BUILD%" PzKahluaRunner "%KIT%" "%ROOT%\TESTS\specs_gate2" --mod "%ROOT%\zul2" %*
set "EC=%ERRORLEVEL%"
popd
exit /b %EC%
