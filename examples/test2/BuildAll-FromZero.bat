rem Install: DirectX DSK
rem Install: DevArt (install on GAC - check licenced ok before final builds)
rem Install: c:\Work\SMIVNC\SMIVNC3\ ACTIVEX
rem Install: c:\Work\SMICSScript\Dependencies\QWhale\
rem Install: c:\Work\CCM\CCM.TicketServer\CCM.TicketServer.Setup\Dependencies\nsis-2.46-setup.exe

@echo off

pushd .
cd ..\..\SMC\SMC.Link
call SVN_CheckOut.bat
call BuildAll.bat
popd

pushd .
cd ..\..\SREDX\SRE
call BuildAll.bat
popd

pushd .
cd ..\..\SOJA\SOJA
call BuildAll.bat
popd
