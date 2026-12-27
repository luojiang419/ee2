/* Based on: http://www.brokestream.com/udp_redirect.html

  MonaNATProxy

*/

#include <stdio.h>
#include <stdlib.h>
#include <sys/socket.h>
#include <netinet/in.h>
#include <stdbool.h>
#include <time.h>
#include <arpa/inet.h>

#include <iostream>
#include <fstream>
#include <string>

#define MonaNATUseBoostThread
#undef MonaNATUseBoostThread
#ifdef MonaNATUseBoostThread
#include <boost/thread.hpp>
#else
#include <unistd.h>
#include <algorithm>
#include <vector>
#include <cstdlib>
#include <cstring>
#include <sstream>
#include <pthread.h>
pthread_t PthreadTimeoutThread1;
#endif

using namespace std;

bool Debug = false;
//Uncheck if not DEBUG LOOOOOOOG
//#define DebugLog

//#include <thread.h>
time_t LastReceivedTime;
#ifdef MonaNATUseBoostThread
void CheckTimeouts(){
#else
void *CheckTimeouts(void *arg){
#endif
while(true){
	if(Debug){
    printf("MonaNAT-Proxy-C++: checking timeouts\n");
}
    time_t TimeNow = time(NULL);
    if ((TimeNow - 300) > LastReceivedTime){
    	if(Debug){
    	printf("no packet recived during last 5 minutes. Exiting...\n");
    	}
    	exit(0);
    }
	sleep(10);
}
}

/*#include <boost/algorithm/string.hpp> // include Boost, a C++ library
std::string target("Would you like a foo of chocolate. Two foos of chocolate?");
void find_and_replace(string& source, string const& find, string const& replace)
{
	boost::replace_all(source, find, replace);
}

void find_and_replace_ws(wstring& source, wstring const& find, wstring const& replace)
{
	boost::replace_all(source, find, replace);
}*/

#ifdef DebugLog
std::ofstream LOG;
#endif

#include <random>

int Get_random_integer() {
	int random_integer = time(NULL);
	try {
		std::random_device rd;     // only used once to initialise (seed) engine
		std::mt19937 rng(rd());    // random-number engine used (Mersenne-Twister in this case)
		std::uniform_int_distribution<int> uni(1, 2147483647); // guaranteed unbiased
		random_integer = uni(rng);
	}
	catch (...) {

	}
	return random_integer;
}

std::string random_string(size_t length)
{
	srand((unsigned int)Get_random_integer());
	auto randchar = []() -> char
	{
		const char charset[] =
			"0123456789"
			"ABCDEFGHIJKLMNOPQRSTUVWXYZ"
			"abcdefghijklmnopqrstuvwxyz";
		const size_t max_index = (sizeof(charset) - 1);
		return charset[rand() % max_index];
	};
	std::string str(length, 0);
	std::generate_n(str.begin(), length, randchar);
	return str;
}

std::string random_string_int(size_t length)
{
	srand((unsigned int)Get_random_integer());
	auto randchar = []() -> char
	{
		const char charset[] =
			"0123456789";
		const size_t max_index = (sizeof(charset) - 1);
		return charset[rand() % max_index];
	};
	std::string str(length, 0);
	std::generate_n(str.begin(), length, randchar);
	return str;
}

std::string trololo(std::string troll) {
	//const char* ca = troll.c_str();
	int ca_l = troll.length();
	char* ca2 = new char[ca_l];
	memset(ca2, 0, sizeof(char)*ca_l);
	int ca2_l = 0;
	std::stringstream ss;
	ss.clear();
	char tmpch[3];
	int tmpchint;
	int tmpch_pos;
	for (int i = 0; i<ca_l; ++i) {
		tmpch_pos = i % 2;
		tmpch[tmpch_pos] = troll[i];
		if (tmpch_pos == 1) {
			tmpch[2] = '\0';
			ss << std::hex << tmpch;
			ss >> tmpchint;
			ca2[ca2_l++] = tmpchint;
			ss.clear();
		}
	}
	std::string troll2 = std::string(ca2, ca2_l);
	delete ca2;
	return troll2;

}

bool AllowOnJoinMessageSending = false;

int main(int argc, char *argv[]) {
	//if (argc < 6) {
	if (argc < 6) { //5 is enough, we dont need validation here.
		printf("MonaNAT-Proxy-C++:  Usage: %s MonaNATPort ClientIP HostIP ServerIP GameMode Anything\n",argv[0]);
		//printf("Usage: %s our-ip our-port send-to-ip send-to-port\n",argv[0]);
		//printf("Usage: %s our-ip our-port             # echo mode\n",argv[0]);
		exit(1);
	}
    LastReceivedTime = time(NULL);

    bool CurrentGameModeEE2 = false;
    bool CurrentGameModeEE1 = false;

    //Prepare "Joined Room" message: 
    //❤ I joined this room connected to the one of MonaNAT® Servers. Learn more about MonaNAT at: https://ee2.eu/multiplayer/help/#monanat ツ
    std::string JoinedMessagePart1 = "0100";
    
    //Disabling Random function and using Default one for tests:
    /*std::string JoinedMessageRandom = random_string(3);

    		char Rstr[65535];
		    char * Rpin = const_cast<char*>(JoinedMessageRandom.c_str());;
		    const char * hex = "0123456789ABCDEF";
		    char * Rpout = Rstr;
		    int Ri = 0;
		    for(; Ri < JoinedMessageRandom.length(); ++Ri){
		        *Rpout++ = hex[(*Rpin>>4)&0xF];
		        *Rpout++ = hex[(*Rpin++)&0xF];
		        //*Rpout++ = ':';
		    }
		    *Rpout++ = hex[(*Rpin>>4)&0xF];
		    *Rpout++ = hex[(*Rpin)&0xF];
		    *Rpout = 0;
    std::string JoinedMessagePart2Random = std::string(Rstr, 6);*/

    std::string JoinedMessagePart2Random = "B727B2";
    std::string JoinedMessagePart3 = "23480000060003000000009F000000058C605B1600008B00E29DA42049206A6F696E6564207468697320726F6F6D20636F6E6E656374656420746F20746865206F6E65206F66204D6F6E614E4154C2AE20536572766572732E204C6561726E206D6F72652061626F7574204D6F6E614E41542061743A2068747470733A2F2F6565322E65752F6D756C7469706C617965722F68656C702F236D6F6E616E617420E3838400";

    //std::string JoinedMessageStr = "0000000100B8A9A923480000060003000000009F000000058C605B1600008B00E29DA42049206A6F696E6564207468697320726F6F6D20636F6E6E656374656420746F20746865206F6E65206F66204D6F6E614E4154C2AE20536572766572732E204C6561726E206D6F72652061626F7574204D6F6E614E41542061743A2068747470733A2F2F6565322E65752F6D756C7469706C617965722F68656C702F236D6F6E616E617420E3838400";
    std::string JoinedMessageStr = "";// = JoinedMessagePart1 + JoinedMessagePart2Random + JoinedMessagePart3;
    bool GotHeaderIdentification = false;
	std::string HeaderString = "FFFFFF";
    JoinedMessageStr = HeaderString + JoinedMessagePart1 + JoinedMessagePart2Random + JoinedMessagePart3;
	std::string troll = JoinedMessageStr;
	int OnJoiNca_l = troll.length();
	char* OnJoiNca2 = new char[OnJoiNca_l];
	memset(OnJoiNca2, 0, sizeof(char)*OnJoiNca_l);
	uint32_t JoinMessageLen = 0;
    

	/*
	std::string JoinedMessageStr2 = "0000000103153B072348000007010011000000110000000000000005FF00";
	std::string Atroll = JoinedMessageStr2;
	int Aca_l = Atroll.length();
	char* Aca2 = new char[Aca_l];
	memset(Aca2, 0, sizeof(char)*Aca_l);
	int Aca2_l = 0;
	std::stringstream Ass;
	Ass.clear();
	char Atmpch[3];
	int Atmpchint;
	int Atmpch_pos;
	for (int i = 0; i<Aca_l; ++i) {
		Atmpch_pos = i % 2;
		Atmpch[Atmpch_pos] = Atroll[i];
		if (Atmpch_pos == 1) {
			Atmpch[2] = '\0';
			Ass << std::hex << Atmpch;
			Ass >> Atmpchint;
			Aca2[Aca2_l++] = Atmpchint;
			Ass.clear();
		}
	}
	std::string Atroll2 = std::string(Aca2, Aca2_l);
	uint32_t AJoinMessageLen = Aca2_l - 1;*/

    #ifdef DebugLog
    std::string LogFileName = "MonaNATLog-" + std::to_string(LastReceivedTime) + ".txt";
	if (!LOG.is_open())
	{
		LOG.open(LogFileName.c_str(), std::ios::out | std::ios::binary);
	}
	LOG << "MonaNATLog: Started at: " << LastReceivedTime << std::endl;
	#endif

	char *LocalPort = argv[1];
	char *ClientIP = argv[2];
	char *HostIP = argv[3];
	char *ThisMonaNATServerIP = argv[4];

	string GameMode = argv[5];
	if(GameMode == "EE2_WITH_ONJOIN_MSG"){
		AllowOnJoinMessageSending = true;
		CurrentGameModeEE2 = true;
		if(Debug){
           printf("MonaNAT-Proxy-C++: Current Game Mode is: EE2_WITH_ONJOIN_MSG\n");
        }
	}
	else if(GameMode == "EE2"){
		AllowOnJoinMessageSending = false;
		CurrentGameModeEE2 = true;
		if(Debug){
           printf("MonaNAT-Proxy-C++: Current Game Mode is: EE2\n");
        }
	}
	else if(GameMode == "EE1"){
		AllowOnJoinMessageSending = false;
		CurrentGameModeEE1 = true;
		if(Debug){
           printf("MonaNAT-Proxy-C++: Current Game Mode is: EE1\n");
        }
	}
	else {
		AllowOnJoinMessageSending = false;
		if(Debug){
           printf("MonaNAT-Proxy-C++: Current Game Mode is: OTHER\n");
        }
	}

	if(Debug){
		printf("MonaNAT-Proxy-C++: HostIParg: %s, ClientIParg: %s, ServerIP: %s.\n",HostIP,ClientIP,ThisMonaNATServerIP);
	 }
    
	int os=socket(PF_INET,SOCK_DGRAM,IPPROTO_IP);

	struct sockaddr_in a;
	a.sin_family=AF_INET;
	//a.sin_addr.s_addr=inet_addr(argv[1]); //unchecked so it's local address
	a.sin_addr.s_addr=inet_addr(argv[4]); //unchecked so it's local address
    a.sin_port=htons(atoi(argv[1]));
	if(bind(os,(struct sockaddr *)&a,sizeof(a)) == -1) {
		//if(Debug){
		printf("MonaNAT-Proxy-C++: Can't bind our address (%s:%s)\n", argv[4],argv[1]);
	//}
		exit(1); 
	}
	else {
	printf("MonaNAT-Proxy-C++: All set. Listening on ip:port: (%s:%s)\n", argv[4],argv[1]);
	}

	//if(argc==5) {
	a.sin_addr.s_addr=inet_addr(ClientIP); 
	//a.sin_port=htons(atoi(argv[4]));

    struct sockaddr_in b;
	b.sin_family=AF_INET;
    b.sin_addr.s_addr=inet_addr(HostIP);

	struct sockaddr_in sa;
	struct sockaddr_in da;
	da.sin_addr.s_addr=0;

	bool GotClientPort = false;
	bool GotHostPort = false;

	//TRUE FOR TESTS ONLY
	bool SentOnJoinMsgHost = false;


	//24.03.2019 Disabling this feature due to detected bugs. Switching to true does the job.
	//SentOnJoinMsgHost = true;
	//Nvm we will try to add additional host-check by MonaNAT API.


	bool SentOnJoinMsgClient = false;
	bool GotFirstConnectionDate = false;
	time_t FirstConnectionDate;

	int UnknownPacketsCount = 0;
	char UnknownBuf[65535];
	uint32_t UnknownN = 0;

	#ifdef MonaNATUseBoostThread
    boost::thread CheckTimeoutsBoost(CheckTimeouts);
    #else
    int ThreadErr;
	ThreadErr = pthread_create(&PthreadTimeoutThread1, NULL, CheckTimeouts, NULL);
        if (ThreadErr != 0){
            //if(Debug){
                printf("MonaNAT-Proxy-C++: Can't create the Timeout thread :[%s]\n", strerror(ThreadErr));
                exit(1);
            //}
        }
        else {
        	if(Debug){
                printf("MonaNAT-Proxy-C++: Timeout Thread created successfully\n");
            }
        }
	#endif
	
	//thread t1(CheckTimeouts);

	while(1) {
		char buf[65535];
		uint32_t sn=sizeof(sa);
		//printf("MonaNAT-C++: listening...\n");
		uint32_t n=recvfrom(os,buf,sizeof(buf),0,(struct sockaddr *)&sa,&sn);
		LastReceivedTime = time(NULL);
		if(Debug){
		printf("MonaNAT-Proxy-C++: received\n");
	    }
		if(n<=0){
		continue; 
	    }
		if(a.sin_addr.s_addr == sa.sin_addr.s_addr){
			if(Debug){
		   printf("MonaNAT-Proxy-C++: this is request from A\n");
		   }
           a.sin_port = sa.sin_port;
           GotClientPort = true;
           if(GotHostPort){
           sendto(os,buf,n,0,(struct sockaddr *)&b,sizeof(b));

           //DontWorkNotNeededHere
           //Test sending on Join Message:
           /*if(!SentOnJoinMsgClient){
           		//SentOnJoinMsgClient = true;
           		sendto(os,ca2,JoinMessageLen,0,(struct sockaddr *)&b,sizeof(b));
           }*/

           	#ifdef DebugLog

           	char str[65535];
		    char * pin = buf;
		    const char * hex = "0123456789ABCDEF";
		    char * pout = str;
		    int i = 0;
		    for(; i < n; ++i){
		        *pout++ = hex[(*pin>>4)&0xF];
		        *pout++ = hex[(*pin++)&0xF];
		        *pout++ = ':';
		    }
		    *pout++ = hex[(*pin>>4)&0xF];
		    *pout++ = hex[(*pin)&0xF];
		    *pout = 0;
			  

			LOG << "[" << LastReceivedTime << "] Len: " << n << " A: " << str << std::endl;
			#endif

           continue;
           }

		}
		else if(b.sin_addr.s_addr == sa.sin_addr.s_addr){
		   if(Debug){
		   printf("MonaNAT-Proxy-C++: this is request from B\n");
		   }
		   b.sin_port = sa.sin_port;
		   GotHostPort = true;
		   if(GotClientPort){
           sendto(os,buf,n,0,(struct sockaddr *)&a,sizeof(a));

           #ifdef DebugLog
           	char str[65535];
		    char * pin = buf;
		    const char * hex = "0123456789ABCDEF";
		    char * pout = str;
		    int i = 0;
		    for(; i < n; ++i){
		        *pout++ = hex[(*pin>>4)&0xF];
		        *pout++ = hex[(*pin++)&0xF];
		        *pout++ = ':';
		    }
		    *pout++ = hex[(*pin>>4)&0xF];
		    *pout++ = hex[(*pin)&0xF];
		    *pout = 0;
			LOG << "[" << LastReceivedTime << "] Len: " << n << " B: " << str << std::endl;
		   #endif

			//Test sending on Join Message:
           if(!SentOnJoinMsgHost && AllowOnJoinMessageSending){
           		if(!GotFirstConnectionDate){
           			GotFirstConnectionDate = true;
           			FirstConnectionDate = LastReceivedTime;
           		}

           		if(!GotHeaderIdentification){
           			if(n > 2){
           			char Xstr[65535];
		    		char * Xpin = buf;
		    		const char * Xhex = "0123456789ABCDEF";
		    		char * Xpout = Xstr;
		    		int Xi = 0;
		    		for(; Xi < 2; ++Xi){
			       	 *Xpout++ = Xhex[(*Xpin>>4)&0xF];
			        *Xpout++ = Xhex[(*Xpin++)&0xF];
			        //*pout++ = ':';
				    }
				    *Xpout++ = Xhex[(*Xpin>>4)&0xF];
				    *Xpout++ = Xhex[(*Xpin)&0xF];
				    *Xpout = 0;

				    HeaderString = std::string(Xstr, 6);
					#ifdef DebugLog
           			LOG << "[" << LastReceivedTime << " Getting Header] Len: " << 2 << " B: " << HeaderString.c_str() << std::endl;
		   			#endif
				    std::size_t TimeSize = HeaderString.find("F");
					if (TimeSize == std::string::npos) {
						JoinedMessageStr = HeaderString + JoinedMessagePart1 + JoinedMessagePart2Random + JoinedMessagePart3;
					    troll = JoinedMessageStr;
						int OnJoiNca2_l = 0;
						std::stringstream OnJoiNss;
						OnJoiNss.clear();
						char OnJoiNtmpch[3];
						int OnJoiNtmpchint;
						int OnJoiNtmpch_pos;
						for (int i = 0; i<OnJoiNca_l; ++i) {
							OnJoiNtmpch_pos = i % 2;
							OnJoiNtmpch[OnJoiNtmpch_pos] = troll[i];
							if (OnJoiNtmpch_pos == 1) {
								OnJoiNtmpch[2] = '\0';
								OnJoiNss << std::hex << OnJoiNtmpch;
								OnJoiNss >> OnJoiNtmpchint;
								OnJoiNca2[OnJoiNca2_l++] = OnJoiNtmpchint;
								OnJoiNss.clear();
							}
						}
						std::string troll2 = std::string(OnJoiNca2, OnJoiNca2_l);
						JoinMessageLen = OnJoiNca2_l - 1;
						#ifdef DebugLog
						//Check if correct
						char str[65535];
					    char * pin = OnJoiNca2;
					    const char * hex = "0123456789ABCDEF";
					    char * pout = str;
					    int i = 0;
					    for(; i < n; ++i){
					        *pout++ = hex[(*pin>>4)&0xF];
					        *pout++ = hex[(*pin++)&0xF];
					        *pout++ = ':';
					    }
					    *pout++ = hex[(*pin>>4)&0xF];
					    *pout++ = hex[(*pin)&0xF];
					    *pout = 0;
           				LOG << "[" << LastReceivedTime << " Got Correct Header] Len: " << JoinMessageLen << " B: " << str << std::endl;
		   				#endif

						GotHeaderIdentification = true;
					}
				    }
				}
           		else {
           			//if(GotHeaderIdentification){
           			time_t Difference = LastReceivedTime - FirstConnectionDate;
           			if(Difference > 5){
           				SentOnJoinMsgHost = true;
           				sendto(os,OnJoiNca2,JoinMessageLen,0,(struct sockaddr *)&a,sizeof(a));
           				//sendto(os,Aca2,AJoinMessageLen,0,(struct sockaddr *)&a,sizeof(a));
           				#ifdef DebugLog
           				char str[65535];
					    char * pin = OnJoiNca2;
					    const char * hex = "0123456789ABCDEF";
					    char * pout = str;
					    int i = 0;
					    for(; i < JoinMessageLen; ++i){
					        *pout++ = hex[(*pin>>4)&0xF];
					        *pout++ = hex[(*pin++)&0xF];
					        *pout++ = ':';
					    }
					    *pout++ = hex[(*pin>>4)&0xF];
					    *pout++ = hex[(*pin)&0xF];
					    *pout = 0;
						LOG << "[" << LastReceivedTime << " Sending on JOIN message] Len: " << JoinMessageLen << " B: " << str << std::endl;
		   				#endif
           			}
           			//}
           		}
           	}

           continue; 
		   }
		}
		else {
		   //HostQuit Fix:
		   if(UnknownPacketsCount >= 1){
		   if(da.sin_addr.s_addr == sa.sin_addr.s_addr){
		   if(GotClientPort){
		   		//Host was unknown
		   		b.sin_port = sa.sin_port;
		   		b.sin_addr.s_addr = sa.sin_addr.s_addr;
		   		GotHostPort = true;
		   		sendto(os,UnknownBuf,UnknownN,0,(struct sockaddr *)&a,sizeof(a));
		   		sendto(os,buf,n,0,(struct sockaddr *)&a,sizeof(a));
                UnknownPacketsCount = 0;
                if(Debug){
                	printf("MonaNAT-Proxy-C++: Set a new address and port of user B after HostQuit\n");
                }

                #ifdef DebugLog

	           	char str[65535];
			    char * pin = buf;
			    const char * hex = "0123456789ABCDEF";
			    char * pout = str;
			    int i = 0;
			    for(; i < n; ++i){
			        *pout++ = hex[(*pin>>4)&0xF];
			        *pout++ = hex[(*pin++)&0xF];
			        *pout++ = ':';
			    }
			    *pout++ = hex[(*pin>>4)&0xF];
			    *pout++ = hex[(*pin)&0xF];
			    *pout = 0;

                LOG << "[" << LastReceivedTime << " Set a new address and port of user B after HostQuit] Len: " << n << " B UnknownBuff: " << UnknownBuf << std::endl;
				LOG << "[" << LastReceivedTime << " Set a new address and port of user B after HostQuit] Len: " << n << " B Buff: " << str << std::endl;
				#endif
		   	}
		   	else if(GotHostPort){
		   		//Client was unknown
		   		a.sin_port = sa.sin_port;
		   		a.sin_addr.s_addr = sa.sin_addr.s_addr;
		   		GotClientPort = true;
		   		sendto(os,UnknownBuf,UnknownN,0,(struct sockaddr *)&b,sizeof(b));
		   		sendto(os,buf,n,0,(struct sockaddr *)&b,sizeof(b));
		   		UnknownPacketsCount = 0;
		   		if(Debug){
		   			printf("MonaNAT-Proxy-C++: Set a new address and port of user A after HostQuit\n");
		   		}

		   		#ifdef DebugLog
		   		char str[65535];
			    char * pin = buf;
			    const char * hex = "0123456789ABCDEF";
			    char * pout = str;
			    int i = 0;
			    for(; i < n; ++i){
			        *pout++ = hex[(*pin>>4)&0xF];
			        *pout++ = hex[(*pin++)&0xF];
			        *pout++ = ':';
			    }
			    *pout++ = hex[(*pin>>4)&0xF];
			    *pout++ = hex[(*pin)&0xF];
			    *pout = 0;
                LOG << "[" << LastReceivedTime << " Set a new address and port of user A after HostQuit] Len: " << n << " A UnknownBuff: " << UnknownBuf << std::endl;
				LOG << "[" << LastReceivedTime << " Set a new address and port of user A after HostQuit] Len: " << n << " A Buff: " << str << std::endl;
				#endif
		   	}
		   }
		   else{
		   	    if(Debug){
		   			printf("MonaNAT-Proxy-C++: Unknown address is not the same at second request, reverting changes...\n");
		   		}
		   		UnknownPacketsCount = 0;
		   }

		   }
		   else {
		   GotClientPort = false;
           GotHostPort = false;
           UnknownPacketsCount = UnknownPacketsCount + 1;
           da.sin_addr.s_addr = sa.sin_addr.s_addr;
           da.sin_port = sa.sin_port;
           //UnknownBuf = buf;
           strcpy(UnknownBuf, buf);
           UnknownN = n;
           }

		   if(Debug){
           char str[INET_ADDRSTRLEN];
           inet_ntop(AF_INET, &(sa.sin_addr), str, INET_ADDRSTRLEN);
		   printf("MonaNAT-Proxy-C++: this is request from UNKNOWN USER: %s, UnknownCount: %d\n",str,UnknownPacketsCount);
		   }

		   		#ifdef DebugLog
		   		char str[65535];
			    char * pin = buf;
			    const char * hex = "0123456789ABCDEF";
			    char * pout = str;
			    int i = 0;
			    for(; i < n; ++i){
			        *pout++ = hex[(*pin>>4)&0xF];
			        *pout++ = hex[(*pin++)&0xF];
			        *pout++ = ':';
			    }
			    *pout++ = hex[(*pin>>4)&0xF];
			    *pout++ = hex[(*pin)&0xF];
			    *pout = 0;
                LOG << "[" << LastReceivedTime << " Unknown Packet] Len: " << n << " : " << str << std::endl;
				#endif
		}

		/*if(argc==3) { sendto(os,buf,n,0,(struct sockaddr *)&sa,sn);
		} else if(sa.sin_addr.s_addr==a.sin_addr.s_addr && sa.sin_port==a.sin_port) {
			if(da.sin_addr.s_addr) sendto(os,buf,n,0,(struct sockaddr *)&da,sizeof(da));
		} else {
			sendto(os,buf,n,0,(struct sockaddr *)&a,sizeof(a));
			da=sa;
		}*/
	}

	//Delete only if this function exists!
	delete OnJoiNca2;
	//delete Aca2;
}
