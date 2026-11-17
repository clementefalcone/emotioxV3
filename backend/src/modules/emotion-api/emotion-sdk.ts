import { FACE_EMOTION_JS } from './face-emotion-js';

interface EmotionSdkConfig {
    apiBaseUrl: string;
    maxSamples: number;
}

export const generateEmotionSdk = ({ apiBaseUrl, maxSamples }: EmotionSdkConfig): string => `(function(){
"use strict";
var C=${JSON.stringify({ api: apiBaseUrl, modelUrl: `${apiBaseUrl}/media/face-api-models`, maxSamples })};
${FACE_EMOTION_JS}
var SAMPLE_MS=50;
var session=null;
function openCamera(){
    return navigator.mediaDevices.getUserMedia({video:{width:{ideal:320},height:{ideal:240},facingMode:"user"},audio:false}).then(function(stream){
        var v=document.createElement("video");
        v.setAttribute("autoplay","");v.setAttribute("muted","");v.setAttribute("playsinline","");
        v.style.cssText="position:fixed;top:-9999px;left:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;";
        v.srcObject=stream;
        document.body.appendChild(v);
        return v;
    });
}
function releaseOwnedCamera(s){
    if(!s.ownsVideo||!s.video)return;
    s.video.srcObject.getTracks().forEach(function(track){track.stop();});
    s.video.remove();
}
function sampleFrame(s){
    if(s.isDetecting||s.video.readyState<2)return;
    if(s.samples.length>=C.maxSamples){clearInterval(s.interval);return;}
    var timestamp=Date.now()-s.startedAt;
    s.isDetecting=true;
    detectFaceEmotion(s.video)
    .then(function(detection){if(detection&&session===s)s.samples.push(toEmotionSample(detection,timestamp));},function(){s.failedFrames++;})
    .then(function(){s.isDetecting=false;});
}
function postSamples(s){
    return fetch(C.api+"/v1/emotions/analyze",{
        method:"POST",
        headers:{"Content-Type":"application/json","X-Api-Key":s.apiKey},
        body:JSON.stringify({samples:s.samples})
    }).then(function(response){
        return response.json().then(function(body){
            if(!response.ok)throw new Error("EmotioX: "+response.status+" "+(body.message||""));
            body.failedFrames=s.failedFrames;
            return body;
        });
    });
}
window.EmotioX={
    start:function(options){
        if(session)return Promise.reject(new Error("EmotioX: already running, call stop() first"));
        if(!options||!options.apiKey)return Promise.reject(new Error("EmotioX: start({apiKey}) requires apiKey"));
        var s={apiKey:options.apiKey,ownsVideo:!options.video,video:options.video||null,samples:[],failedFrames:0,isDetecting:false,interval:null};
        session=s;
        return Promise.resolve()
        .then(function(){return s.video||openCamera();})
        .then(function(video){s.video=video;return loadFaceApiModels(C.modelUrl);})
        .then(function(){
            estimateActionUnits=createActionUnitEstimator();
            s.startedAt=Date.now();
            s.interval=setInterval(function(){sampleFrame(s);},SAMPLE_MS);
        },function(err){
            releaseOwnedCamera(s);
            session=null;
            throw err;
        });
    },
    stop:function(){
        var s=session;
        if(!s||!s.interval)return Promise.reject(new Error("EmotioX: not running, wait for start() to resolve"));
        session=null;
        clearInterval(s.interval);
        releaseOwnedCamera(s);
        if(s.samples.length===0)return Promise.reject(new Error("EmotioX: no face detected during capture"));
        return postSamples(s);
    }
};
})();`;
