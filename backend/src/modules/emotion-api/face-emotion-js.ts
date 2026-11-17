export const FACE_EMOTION_JS = `var AU_BASELINE_SAMPLES=10;
var EXPRESSION_MAP={happy:"joy",sad:"sadness",angry:"anger",surprised:"surprise",disgusted:"disgust",fearful:"fear",neutral:"neutral"};
var AU_RULES={AU1:["innerBrowHeight",1,0.15],AU2:["outerBrowHeight",1,0.15],AU4:["browGap",-1,0.10],AU6:["eyeOpening",-1,0.06],AU12:["cornerLift",1,0.15],AU15:["cornerLift",-1,0.10],AU20:["mouthWidth",1,0.25],AU25:["lipGap",1,0.15],AU26:["jawDrop",1,0.30]};
function measureFace68(points){
    if(!points||points.length<68)return null;
    var dist=function(a,b){return Math.sqrt((points[a].x-points[b].x)*(points[a].x-points[b].x)+(points[a].y-points[b].y)*(points[a].y-points[b].y));};
    var ref=dist(39,42);
    if(ref<=0)return null;
    return{
        innerBrowHeight:(dist(21,39)+dist(22,42))/2/ref,
        outerBrowHeight:(dist(17,36)+dist(26,45))/2/ref,
        browGap:dist(21,22)/ref,
        eyeOpening:(dist(37,41)+dist(38,40)+dist(43,47)+dist(44,46))/4/ref,
        mouthWidth:dist(48,54)/ref,
        cornerLift:((points[62].y+points[66].y)/2-(points[48].y+points[54].y)/2)/ref,
        lipGap:dist(62,66)/ref,
        jawDrop:dist(33,8)/ref
    };
}
function medianOf(values){
    var sorted=values.slice().sort(function(a,b){return a-b;});
    var mid=Math.floor(sorted.length/2);
    return sorted.length%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2;
}
function createActionUnitEstimator(){
    var baselineSamples=[];
    return function(points){
        var measures=measureFace68(points);
        if(!measures)return null;
        if(baselineSamples.length<AU_BASELINE_SAMPLES)baselineSamples.push(measures);
        var units={};
        for(var unit in AU_RULES){
            var rule=AU_RULES[unit];
            var baseline=medianOf(baselineSamples.map(function(sample){return sample[rule[0]];}));
            units[unit]=Math.max(0,Math.min(1,rule[1]*(measures[rule[0]]-baseline)/rule[2]));
        }
        units.AU20=units.AU20*(1-units.AU12);
        return units;
    };
}
var estimateActionUnits=createActionUnitEstimator();
function roundTo3(value){return Math.round(value*1000)/1000;}
function toEmotionSample(detection,timestamp){
    var best="neutral",bestScore=0,expressions={};
    for(var key in detection.expressions){
        if(!EXPRESSION_MAP[key])continue;
        expressions[EXPRESSION_MAP[key]]=roundTo3(detection.expressions[key]);
        if(detection.expressions[key]>bestScore){bestScore=detection.expressions[key];best=EXPRESSION_MAP[key];}
    }
    var units=estimateActionUnits(detection.landmarks.positions)||{AU1:0,AU2:0,AU4:0,AU6:0,AU12:0,AU15:0,AU20:0,AU25:0,AU26:0};
    var actionUnits={};
    for(var unit in units)actionUnits[unit]=roundTo3(units[unit]);
    return{timestamp:timestamp,emotion:best,confidence:roundTo3(bestScore),expressions:expressions,actionUnits:actionUnits};
}
function loadFaceApiModels(modelUrl){
    return new Promise(function(resolve,reject){
        var onScript=function(){
            faceapi.tf.setWasmPaths("https://cdn.jsdelivr.net/npm/@tensorflow/tfjs-backend-wasm@"+faceapi.tf.version_core+"/dist/");
            faceapi.tf.ready().then(function(){
                return Promise.all([
                    faceapi.nets.tinyFaceDetector.loadFromUri(modelUrl),
                    faceapi.nets.faceLandmark68Net.loadFromUri(modelUrl),
                    faceapi.nets.faceExpressionNet.loadFromUri(modelUrl)
                ]);
            }).then(resolve,reject);
        };
        if(window.faceapi){onScript();return;}
        var sc=document.createElement("script");
        sc.src="https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.14/dist/face-api.js";
        sc.onload=onScript;
        sc.onerror=reject;
        document.head.appendChild(sc);
    });
}
function detectFaceEmotion(video){
    return faceapi.detectSingleFace(video,new faceapi.TinyFaceDetectorOptions({inputSize:320,scoreThreshold:0.25}))
    .withFaceLandmarks()
    .withFaceExpressions();
}`;
