start:
	#g++ -Ofast -static -static-libgcc -static-libstdc++ -std=c++11 MonaNATProxy.cpp -o MonaNATProxy -lboost_system -lpthread -lboost_thread -lboost_filesystem -fstack-protector-all -pthread -Wwrite-strings
	#g++ -Ofast -static -static-libgcc -static-libstdc++ -std=c++11 MonaNATServer.cpp -o MonaNATServer -lboost_system -lpthread -lboost_thread -lboost_filesystem -fstack-protector-all -pthread -Wwrite-strings
	#New, without Boost:
	g++ -O2 -static -static-libgcc -static-libstdc++ -std=c++11 MonaNATProxy.cpp -o MonaNATProxy -lpthread -fstack-protector-all -pthread -Wwrite-strings
	g++ -O2 -static -static-libgcc -static-libstdc++ -std=c++11 MonaNATServer.cpp -o MonaNATServer -lpthread -fstack-protector-all -pthread -Wwrite-strings