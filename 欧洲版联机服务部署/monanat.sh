#!/bin/bash
# simple watchdog for a process
MonaNATPort=26969
echo "Dr.MonaLisa's Auto-restart MonaNAT script. Starting in 5 seconds..." # your process is gone
sleep 5

function cleanup {
  echo "Quitting MonaNAT..."
  if [ "$(pidof MonaNATServer)" ] 
  then
  killall -9 MonaNATServer
  echo "Killed existing copy of MonaNAT-Launcher..."
  fi
}
trap cleanup EXIT
#if [ $(pidof -x monanat.sh| wc -w) -gt 2 ]; then 
if pidof -o %PPID -x "monanat.sh">/dev/null; then
    echo "More than 1 instance of MonaNAT.sh running. Killing all... Please restart the script"
  if [ "$(pidof MonaNATServer)" ] 
    then
    killall -9 MonaNATServer
    echo "Killed all existing MonaNAT-Launcher instances..."
    fi
  killall -9 MonaNATServer
    exit
fi
echo "Dr.MonaLisa's Auto-restart MonaNAT script. Checking for existing monaNAT instances..." # your process is gone
if [ "$(pidof MonaNATServer)" ] 
then
killall -9 MonaNATServer
echo "Killed all existing MonaNAT-Launcher instances..."
fi
while :
do
echo "Starting MonaNAT..." # your process is gone
MonaNAT/MonaNATServer $MonaNATPort &
Child2=$!
while :
do
/usr/bin/stat /proc/$Child2 >/dev/null 2>&1 # is the process id still present ?
if [ $? -ne 0 ]
then
pkill -9 monanat.sh
echo "MonaNAT has crashed. Log saved to Crashes.txt. Restarting..." # your process is gone
echo "MonaNAT Crashed at Time: $(date)" >> ./Crashes.txt
killall -9 MonaNATServer
sleep 2
break
fi
sleep 10 # checking interval - you can use another one
done
done
