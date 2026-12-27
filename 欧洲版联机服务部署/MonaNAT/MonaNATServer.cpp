#include <stdio.h>
#include <stdlib.h>
#include <sys/socket.h>
#include <netinet/in.h>
#include <stdbool.h>
#include <time.h>
#include <arpa/inet.h>
//#include <boost/thread.hpp>

bool Debug = false;
bool PythonFalseCppTrue = true;

//#include <thread.h>
time_t LastReceivedTime;
/*void CheckTimeouts(){
while(true){
	if(Debug){
    printf("Launcher MonaNAT-C++: checking timeouts\n");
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
}*/

#include <string>
#include <sstream>
#include <vector>
//#include <boost/filesystem.hpp> //disabled 31.07.2019
#include <unistd.h>
#include <cstring>

using namespace std;
vector<string> &split(const string &s, char delim, vector<string> &elems) {
    stringstream ss(s);
    string item;
    while (getline(ss, item, delim)) {
        elems.push_back(item);
    }
    return elems;
}


vector<string> split(const string &s, char delim) {
    vector<string> elems;
    split(s, delim, elems);
    return elems;
}
int var_glb;

#include <signal.h>
int main(int argc, char *argv[]) {
	signal(SIGCHLD, SIG_IGN); //Fix for zombie processes
	if (argc!=0 && argc!=2) {
		printf("Launcher MonaNAT-Server-C++:  Usage: %s our-port\n",argv[0]);
		//printf("Usage: %s our-ip our-port send-to-ip send-to-port\n",argv[0]);
		//printf("Usage: %s our-ip our-port             # echo mode\n",argv[0]);
		exit(1);
	}
    LastReceivedTime = time(NULL);

	char *LocalPort = argv[1];
	int os=socket(PF_INET,SOCK_DGRAM|SOCK_CLOEXEC,IPPROTO_IP);
	int sockfd = -1;

	struct sockaddr_in a;
	a.sin_family=AF_INET;
	//a.sin_addr.s_addr=inet_addr(argv[1]); //unchecked so it's local address
    a.sin_port=htons(atoi(argv[1]));



	if(sockfd = bind(os,(struct sockaddr *)&a,sizeof(a)) == -1) {
		//if(Debug){
		printf("Launcher MonaNAT-Server-C++: Can't bind our address (%s)\n", argv[1]);
	//}
		exit(1); 
	}
	else {
	printf("Launcher MonaNAT-Server-C++: All set. Listening on port: %s)\n", argv[1]);
    }

	struct sockaddr_in sa;
	struct sockaddr_in da;
	da.sin_addr.s_addr=0;
	//boost::thread CheckTimeoutsBoost(CheckTimeouts);
	//thread t1(CheckTimeouts);

	while(1) {
		char buf[65535];
		uint32_t sn=sizeof(sa);
		if(Debug){
		printf("Launcher MonaNAT-Server-C++: listening...\n");
	    }
	    /*struct timeval tv;
tv.tv_sec = 0;
tv.tv_usec = 100000;
if (setsockopt(os, SOL_SOCKET, SO_RCVTIMEO,&tv,sizeof(tv)) < 0) {
    perror("Error");
}*/
		uint32_t n=recvfrom(os,buf,sizeof(buf),0,(struct sockaddr *)&sa,&sn);
		LastReceivedTime = time(NULL);
		if(Debug){
		printf("Launcher MonaNAT-Server-C++: received\n");
	    }
		if(n<=0){
		continue; 
	    }
	    buf[n] = '\0';
	    vector<string> x = split(buf, ':');
	    if(x.size()>4){
	    	if(x[0] == "MonaNAT"){
	    		string listenPort = x[1];
	    		string listenClient = x[2];
	    		string listenHost = x[3];
	    		string listenMonaNATIP = x[4];
	    		string GameMode = "UNSET";
	    		if(x.size()>5){
	    			GameMode = x[5];
	    		}
	    		string ExeCute = "";
	    		if(PythonFalseCppTrue){
                   ExeCute = "./MonaNAT" + listenPort + " " + listenClient + " " + listenHost + " " + listenMonaNATIP + "";
	    		}
	    		else {
                   ExeCute = listenPort + ":" + listenClient + ":" + listenHost + ":MonaNAT";
	    		}
	    		//printf("ExeCute: %s\n",ExeCute.c_str());
	    		//Send to client that correct:


                /*struct sockaddr_in gaga;
				gaga.sin_family=AF_INET;
				gaga.sin_addr.s_addr=inet_addr(listenMonaNATIP.c_str()); //unchecked so it's local address
    			gaga.sin_port=htons(atoi(argv[1]));
    			if(gaga.sin_addr.s_addr != a.sin_addr.s_addr){
    			   printf("Launcher MonaNAT-C++: Binded Address (%u) != Address from request (%u). Fixing now...\n",a.sin_addr.s_addr,gaga.sin_addr.s_addr);

                    int yes=1;
					if (setsockopt(os, SOL_SOCKET, SO_REUSEADDR, &yes, sizeof(yes)) == -1) {
    				perror("setsockopt");
    				exit(1);
					}
    			   close(sockfd);
    			   close(os);

                   a.sin_family=AF_INET;
    			   a.sin_addr.s_addr = gaga.sin_addr.s_addr;
    			   a.sin_port = inet_addr(argv[1]);
    			   os=socket(PF_INET,SOCK_DGRAM|SOCK_CLOEXEC,IPPROTO_IP);
    			   if(sockfd = bind(os,(struct sockaddr *)&a,sizeof(a)) == -1) {
					//if(Debug){
					printf("Launcher MonaNAT-C++: Can't bind our address (%s:%s)\n", listenMonaNATIP.c_str(), argv[1]);
					
					//}
					exit(1); 
						}
					else {
					printf("Launcher MonaNAT-C++: All set. Listening on port: (%s:%s)\n", listenMonaNATIP.c_str(), argv[1]);
    				}
    			}*/



	    		std::string Conff  = "NATMona";
	    		const char* msg = Conff.c_str();
                size_t msg_length = strlen(msg);
	    		struct sockaddr_in b;
	            b.sin_family=AF_INET;
                b.sin_addr.s_addr=sa.sin_addr.s_addr;
                b.sin_port = sa.sin_port;

	    		sendto(os,msg,msg_length,0,(struct sockaddr *)&b,sizeof(b));

	
	int pid = fork();
    if ( pid == 0 ) 
    {
    	//printf("PID == 0\n");
    	if(PythonFalseCppTrue){
        execl( "MonaNAT/MonaNATProxy","MonaNAT/MonaNATProxy",listenPort.c_str(),listenClient.c_str(),listenHost.c_str(),listenMonaNATIP.c_str(),GameMode.c_str(),"MonaNAT",(char*)0  );
        }
        else {
        /*namespace fs = boost::filesystem;
        fs::path p("udp-relay_mona3.py");
        fs::path full_p = fs::complete(p); // complete == absolute
        string FullPythonScript = ""+full_p.string()+"";
        std::cout << "The absolute path: " << FullPythonScript.c_str();*/
        execl( "/usr/bin/python","python","MonaNAT/udp-relay_mona3.py",ExeCute.c_str(),(char*)0  );
        }
    }

	    	

}
}

		/*if(a.sin_addr.s_addr == sa.sin_addr.s_addr){
			if(Debug){
		   printf("Launcher MonaNAT-C++: this is request from A\n");
		}
           a.sin_port = sa.sin_port;
           GotClientPort = true;
           if(GotHostPort){
           sendto(os,buf,n,0,(struct sockaddr *)&b,sizeof(b));
           }

		}
		else if(b.sin_addr.s_addr == sa.sin_addr.s_addr){
			if(Debug){
		   printf("Launcher MonaNAT-C++: this is request from B\n");
		}
		   b.sin_port = sa.sin_port;
		   GotHostPort = true;
		   if(GotClientPort){
           sendto(os,buf,n,0,(struct sockaddr *)&a,sizeof(a));
		   }
		}*/

	}
}
