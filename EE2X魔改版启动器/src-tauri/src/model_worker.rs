//! 串行武备转换会话。复用Python导出模块，保留原Job预算和游戏硬取消。
use super::*;
use std::io::{BufRead,BufReader,Write};

struct Worker {
    process:resource_budget::ModelProcess,
    input:Option<std::process::ChildStdin>,
    output:Option<BufReader<std::process::ChildStdout>>,
    game:String,bank:PathBuf,generation:u64,
}
static WORKER:AsyncMutex<Option<Worker>>=AsyncMutex::const_new(None);
static REQUEST:std::sync::atomic::AtomicU64=std::sync::atomic::AtomicU64::new(0);

pub(super) async fn prepare<R:Runtime>(app:AppHandle<R>,path:String,body:Option<String>,generation:u64)->Result<Value,String>{
    let started=Instant::now();
    let config=load_config(&app).map_err(|e|e.to_string())?;
    let bank=optional_plugins::model_bank_path(&app,&config)?;
    let mut slot=WORKER.lock().await;
    for attempt in 0..2 {
        if resource_budget::suspended()||generation!=resource_budget::generation()||resource_budget::game_running_in(Path::new(&config.game_dir)).map_err(|e|e.to_string())?{*slot=None;return Err("游戏运行中，模型转换已暂停".into());}
        let reusable=if let Some(worker)=slot.as_mut(){worker.game==config.game_dir&&worker.bank==bank&&worker.generation==generation&&worker.process.try_wait().map_err(|e|e.to_string())?.is_none()}else{false};
        if !reusable{*slot=None;}
        if slot.is_none(){
            let (_,directory,_,tools)=optional_plugins::model_bank_context(&app).await?;
            let mut command=Command::new(directory.join("model-tools/python.exe"));
            command.arg("-B").arg(tools.join("armory_worker.py")).arg("--game").arg(&config.game_dir).arg("--cache").arg(&bank)
                .env("PYTHONUTF8","1").env("PYTHONIOENCODING","utf-8").stdin(Stdio::piped()).stdout(Stdio::piped())
                .stderr(Stdio::from(fs::OpenOptions::new().create(true).write(true).truncate(true).open(bank.join("armory-worker-error.log")).map_err(|e|e.to_string())?));
            let mut process=resource_budget::ModelProcess::spawn(&mut command).map_err(|e|e.to_string())?;
            let input=process.take_stdin().ok_or("无法建立转换请求通道")?;let output=process.take_stdout().ok_or("无法建立转换响应通道")?;
            *slot=Some(Worker{process,input:Some(input),output:Some(BufReader::new(output)),game:config.game_dir.clone(),bank:bank.clone(),generation});
        }
        let worker=slot.as_mut().unwrap();let pid=worker.process.id();
        let request_id=REQUEST.fetch_add(1,Ordering::AcqRel);
        let request=json!({"requestId":request_id,"path":path,"body":body.as_deref().unwrap_or("")});
        let mut input=worker.input.take().ok_or("转换请求通道繁忙")?;let mut output=worker.output.take().ok_or("转换响应通道繁忙")?;
        let mut io=tauri::async_runtime::spawn_blocking(move||{
            let result=(||->Result<Value,String>{
                writeln!(input,"{request}").map_err(|e|e.to_string())?;input.flush().map_err(|e|e.to_string())?;
                let mut line=String::new();if output.read_line(&mut line).map_err(|e|e.to_string())?==0{return Err("转换进程已退出".into());}
                serde_json::from_str(&line).map_err(|e|format!("转换响应无效：{e}"))
            })();(input,output,result)
        });
        let mut interrupted=None;
        for tick in 0..1800 {
            let game=tick%10==0&&resource_budget::game_running_in(Path::new(&config.game_dir)).unwrap_or(true);
            if game||resource_budget::suspended()||generation!=resource_budget::generation(){interrupted=Some("游戏运行中，模型转换已暂停".to_string());break;}
            if io.inner().is_finished(){break;}
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        if !io.inner().is_finished()&&interrupted.is_none(){interrupted=Some("单位模型转换超时，已停止转换进程".into());}
        if let Some(error)=interrupted{let _=worker.process.kill();let _=io.await;*slot=None;return Err(error);}
        let (input,output,result)=(&mut io).await.map_err(|e|e.to_string())?;
        worker.input=Some(input);worker.output=Some(output);
        let reply=match result{
            Ok(reply)=>reply,
            Err(error)=>{
                let status=worker.process.try_wait().map_err(|e|e.to_string())?;
                let idle_exit=reusable&&attempt==0&&status.is_some_and(|status|status.success());
                let detail=if status.is_some_and(|status|status.code()==Some(1)){fs::read_to_string(bank.join("armory-worker-error.log")).unwrap_or_default().lines().rev().find(|line|!line.trim().is_empty()).unwrap_or("").chars().take(400).collect::<String>()}else{String::new()};
                *slot=None;if idle_exit{continue;}return Err(format!("{error}（进程状态 {status:?}）{detail}"));
            }
        };
        if reply["requestId"].as_u64()!=Some(request_id){*slot=None;return Err("转换响应已过期".into());}
        let mut rows:Vec<Value>=read_json(&app_data_dir(&app).map_err(|e|e.to_string())?.join("runtime/armory-preparation.json")).unwrap_or_default();
        rows.push(json!({"at":Utc::now(),"workerPid":pid,"workerReused":reusable,"milliseconds":started.elapsed().as_secs_f64()*1000.0,"timings":reply["timings"],"cached":reply["cached"],"ok":reply["ok"],"request":serde_json::from_str::<Value>(body.as_deref().unwrap_or("{}")).unwrap_or(Value::Null)}));
        if rows.len()>40{rows.drain(..rows.len()-40);}
        let _=write_json_atomic(&app_data_dir(&app).map_err(|e|e.to_string())?.join("runtime/armory-preparation.json"),&rows);
        if reply["ok"]!=true{return Err(format!("模型资源准备失败：{}",reply["error"].as_str().unwrap_or("导出器没有完成转换")));}
        return Ok(reply["result"].clone());
    }
    Err("转换进程暂不可用，请重试".into())
}
